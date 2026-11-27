import { Injectable } from '@angular/core';
import { AppSettings, ConceptNode, Flashcard, QuizQuestion, StudySession, ChatMessage } from '../models/study-session.model';

@Injectable({
  providedIn: 'root'
})
export class LlmService {
  /**
   * Tests the user's Google Gemini API key.
   */
  async testConnection(settings: AppSettings): Promise<{ success: boolean; message: string }> {
    if (!settings.apiKey?.trim()) {
      return { success: false, message: 'A Google Gemini API key is required.' };
    }

    try {
      await this.callGemini(settings.apiKey, [
        { role: 'user', content: 'Respond with exactly this JSON: {"status":"connected"}' }
      ], true);
      return { success: true, message: 'Successfully connected to Google Gemini (Gemini 4 Hydrogen)!' };
    } catch (err: any) {
      return { success: false, message: err.message || 'Connection test failed.' };
    }
  }

  /**
   * Generates a complete StudySession from user content.
   */
  async generateStudySession(
    content: string,
    sourceType: 'text' | 'topic',
    mode: 'standard' | 'quiz' | 'socratic',
    settings: AppSettings
  ): Promise<StudySession> {
    if (!settings.apiKey?.trim()) {
      throw new Error('A Google Gemini API key is required. Add your key in Settings to create a study session.');
    }

    const systemPrompt = `You are InstaTutor, an elite educational architect specializing in cognitive science, micro-learning, and structured pedagogy.
Analyze the user's provided input (${sourceType === 'topic' ? 'Topic name' : 'Source text'}) and construct an interactive micro-learning study session.

You MUST respond with a single valid JSON object strictly matching this TypeScript interface without any conversational prefix or suffix:

interface StudySessionOutput {
  title: string; // Concise, captivating title
  summary: string; // 2-3 sentence high-impact summary
  conceptMap: Array<{
    id: string; // unique string e.g. "c1", "c1-1"
    label: string; // clear concept name
    description?: string; // 1-2 sentence definition
    children?: Array<{
      id: string;
      label: string;
      description?: string;
      children?: Array<{
        id: string;
        label: string;
        description?: string;
      }>;
    }>;
  }>;
  flashcards: Array<{
    id: string;
    front: string; // Clear question or concept inquiry
    back: string; // Precise explanation and key takeaway
    category: string; // Topic category
  }>;
  quizQuestions: Array<{
    id: string;
    question: string;
    options: string[]; // Exactly 4 distinct options
    correctIndex: number; // 0-indexed integer (0, 1, 2, or 3)
    explanation: string; // Detailed pedagogical explanation of why this option is correct and others are flawed
  }>;
}

Constraints:
- Provide 2 to 4 top-level concept nodes with 1 to 3 sub-children each.
- Generate 5 to 8 high-yield flashcards suitable for spaced repetition.
- Generate 4 to 6 rigorous multiple-choice questions with 4 options each.
- All IDs must be unique strings.
- Output ONLY valid, parseable JSON.`;

    const userPrompt = `Learning Mode: ${mode.toUpperCase()}
Source Input Type: ${sourceType.toUpperCase()}
Input Content:
"""
${content}
"""`;

    try {
      const rawJson = await this.callGemini(settings.apiKey, [
        { role: 'user', content: `${systemPrompt}\n\n${userPrompt}` }
      ], true);

      const parsed = this.cleanAndParseJson(rawJson);
      return this.normalizeSession(parsed, content, sourceType, mode);
    } catch (err: any) {
      console.error('Direct LLM call failed:', err);
      throw new Error(`AI Call Failed: ${err.message || 'Check API key or network'}`);
    }
  }

  /**
   * Socratic Chat stream/reply method.
   * Guides the student using Socratic inquiry without giving direct answers,
   * unless explicitly requested by the "Show Me Answer" override.
   */
  async getSocraticReply(
    conversation: ChatMessage[],
    activeSession: StudySession,
    activeConcept: ConceptNode | null,
    settings: AppSettings,
    isShowAnswerRequest: boolean = false
  ): Promise<{ content: string; isHint: boolean }> {
    const conceptContext = activeConcept 
      ? `Active Concept Context: "${activeConcept.label}" (${activeConcept.description || ''})`
      : `General Subject Context: "${activeSession.title}"`;

    const socraticRules = isShowAnswerRequest
      ? `The student clicked "Show Me Answer". Provide a clear, comprehensive, and illuminating explanation of the question/concept, but end with a follow-up reflection question to confirm their understanding.`
      : `CRITICAL SOCRATIC RULES:
1. NEVER reveal the direct final answer or solve the problem outright.
2. Probe understanding through scaffolded hints, analogies, and guiding questions.
3. Keep responses concise, engaging, and friendly (2 to 4 sentences).
4. If the student is close, validate their partial progress and nudge them the remaining distance.
5. If the student is struggling or confused, break down the premise into a simpler sub-question.`;

    const systemPrompt = `You are the InstaTutor Socratic Tutor for "${activeSession.title}".
Session Summary: ${activeSession.summary}
${conceptContext}

${socraticRules}

Tone: Encouraging, intellectually stimulating, rigorous yet accessible.`;

    if (!settings.apiKey?.trim()) {
      throw new Error('A Google Gemini API key is required. Add your key in Settings to continue the conversation.');
    }

    try {
      const fullPrompt = `${systemPrompt}\n\n` + conversation.map(m => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n') + '\n\nASSISTANT:';
      const reply = await this.callGemini(settings.apiKey, [
        { role: 'user', content: fullPrompt }
      ], false);

      return {
        content: reply.trim(),
        isHint: !isShowAnswerRequest
      };
    } catch (e: any) {
      console.error('LLM chat error:', e);
      throw new Error(`Socratic AI Error: ${e.message}`);
    }
  }

  private async callGemini(apiKey: string, messages: { role: string; content: string }[], jsonMode: boolean): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key=${apiKey.trim()}`;
    
    const contents = messages.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));

    const body: any = {
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 4000
      }
    };

    if (jsonMode) {
      body.generationConfig.responseMimeType = 'application/json';
    }

    let response: Response;
    for (let attempt = 0; ; attempt++) {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const retryableStatuses = [429, 500, 502, 503, 504];
      if (response.ok || !retryableStatuses.includes(response.status) || attempt >= 2) break;

      const retryAfter = Number(response.headers.get('Retry-After'));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 10000)
        : 1000 * (2 ** attempt);
      await new Promise(resolve => setTimeout(resolve, delay));
    }

    if (!response.ok) {
      const errorText = await response.text();
      let parsedMessage = errorText;
      try {
        const errObj = JSON.parse(errorText);
        parsedMessage = errObj.error?.message || errorText;
      } catch {}
      throw new Error(`Gemini API Error (${response.status}): ${parsedMessage}`);
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];
    const text = candidate?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Gemini returned an empty response. Check safety filters or prompt length.');
    }
    return text;
  }

  private cleanAndParseJson(text: string): any {
    let cleaned = text.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json\s*/, '').replace(/```\s*$/, '');
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```\s*/, '').replace(/```\s*$/, '');
    }

    // Extract between outermost braces in case of surrounding text
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }

    return JSON.parse(cleaned);
  }

  private normalizeSession(
    raw: any,
    sourceContent: string,
    sourceType: 'text' | 'topic',
    mode: 'standard' | 'quiz' | 'socratic'
  ): StudySession {
    const id = 'session-' + Date.now();
    const now = Date.now();

    const flashcards: Flashcard[] = (raw.flashcards || []).map((fc: any, i: number) => ({
      id: fc.id || `fc-${id}-${i + 1}`,
      front: fc.front || 'Concept inquiry',
      back: fc.back || 'Concept explanation',
      category: fc.category || 'Core',
      difficulty: undefined,
      nextReviewDate: undefined,
      repetitions: 0,
      interval: 1,
      easeFactor: 2.5
    }));

    const quizQuestions: QuizQuestion[] = (raw.quizQuestions || []).map((q: any, i: number) => ({
      id: q.id || `qq-${id}-${i + 1}`,
      question: q.question || 'Review Question',
      options: Array.isArray(q.options) && q.options.length === 4 
        ? q.options 
        : ['Option A', 'Option B', 'Option C', 'Option D'],
      correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
      explanation: q.explanation || 'Detailed concept explanation.',
      userSelectedIndex: undefined
    }));

    const conceptMap: ConceptNode[] = this.normalizeConceptNodes(raw.conceptMap || []);

    const initialChatMessage: ChatMessage = {
      id: `msg-start-${id}`,
      role: 'assistant',
      content: `Welcome to your Socratic study session on "${raw.title || 'this topic'}"! I am your personal tutor. What initial intuition or prior question do you have about this subject?`,
      timestamp: now
    };

    return {
      id,
      createdAt: now,
      title: raw.title || 'Micro-Learning Session',
      summary: raw.summary || 'Interactive study session generated by InstaTutor.',
      conceptMap,
      flashcards,
      quizQuestions,
      chatMessages: [initialChatMessage],
      mode,
      sourceType,
      sourceContent
    };
  }

  private normalizeConceptNodes(nodes: any[]): ConceptNode[] {
    return nodes.map((node, i) => ({
      id: node.id || `node-${i + 1}`,
      label: node.label || 'Concept Node',
      description: node.description || '',
      status: 'exploring',
      children: Array.isArray(node.children) ? this.normalizeConceptNodes(node.children) : undefined
    }));
  }

}
