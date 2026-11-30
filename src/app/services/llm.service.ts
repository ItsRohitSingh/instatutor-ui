import { Injectable } from '@angular/core';
import { ConceptNode, Flashcard, QuizQuestion, StudySession, ChatMessage } from '../models/study-session.model';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable({
  providedIn: 'root'
})
export class LlmService {
  async testConnection(): Promise<{ success: boolean; message: string }> {
    const result = await this.post('/api/test', {});
    if (!isRecord(result) || typeof result['success'] !== 'boolean' || typeof result['message'] !== 'string') {
      throw new Error('Backend returned an invalid connection-test response.');
    }
    return { success: result['success'], message: result['message'] };
  }

  /**
   * Generates a complete StudySession from user content.
   */
  async generateStudySession(
    content: string,
    sourceType: 'text' | 'topic',
    mode: 'standard' | 'quiz' | 'socratic'
  ): Promise<StudySession> {
    try {
      const generated = await this.post('/api/generate', {
        content,
        sourceType,
        mode
      });
      if (!isRecord(generated)) {
        throw new Error('Backend returned an invalid study-session response.');
      }
      return this.normalizeSession(generated, content, sourceType, mode);
    } catch (err: any) {
      console.error('Backend generation request failed:', err);
      throw new Error(`AI Call Failed: ${err.message || 'Check backend configuration or network'}`);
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
    isShowAnswerRequest: boolean = false
  ): Promise<{ content: string; isHint: boolean }> {
    try {
      const reply = await this.post('/api/chat', {
        conversation: conversation.slice(-40).map(message => ({
          role: message.role,
          content: message.content
        })),
        activeSession: {
          title: activeSession.title,
          summary: activeSession.summary
        },
        activeConcept: activeConcept
          ? { label: activeConcept.label, description: activeConcept.description || '' }
          : null,
        isShowAnswerRequest
      });
      if (!isRecord(reply) || typeof reply['content'] !== 'string' || typeof reply['isHint'] !== 'boolean') {
        throw new Error('Backend returned an invalid chat response.');
      }
      return { content: reply['content'], isHint: reply['isHint'] };
    } catch (e: any) {
      console.error('LLM chat error:', e);
      throw new Error(`Socratic AI Error: ${e.message}`);
    }
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const configResponse = await fetch(new URL('config.json', document.baseURI));
    if (!configResponse.ok) {
      throw new Error(`Could not load application configuration (${configResponse.status}).`);
    }

    const config: unknown = await configResponse.json();
    if (typeof config !== 'object' || config === null || !('apiBaseUrl' in config)
      || typeof config.apiBaseUrl !== 'string' || !config.apiBaseUrl.trim()) {
      throw new Error('Backend URL is missing from config.json.');
    }

    const response = await fetch(`${config.apiBaseUrl.replace(/\/+$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    let responseBody: unknown;
    try {
      responseBody = await response.json();
    } catch {
      throw new Error(`Backend returned an unreadable response (${response.status}).`);
    }

    if (!response.ok) {
      const message = typeof responseBody === 'object' && responseBody !== null
        && 'error' in responseBody
        && typeof responseBody.error === 'object'
        && responseBody.error !== null
        && 'message' in responseBody.error
        && typeof responseBody.error.message === 'string'
        ? responseBody.error.message
        : `Backend request failed (${response.status}).`;
      throw new Error(message);
    }

    return responseBody;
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
