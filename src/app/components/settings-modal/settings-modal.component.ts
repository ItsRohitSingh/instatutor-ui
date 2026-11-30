import { Component, inject, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SessionStoreService } from '../../services/session-store.service';
import {
  LucideAngularModule,
  Settings,
  X,
  ShieldCheck,
  AlertCircle,
  Trash2,
  Zap,
  CheckCircle2
} from 'lucide-angular';

@Component({
  selector: 'app-settings-modal',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  template: `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in">
      <div class="relative w-full max-w-xl bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden animate-scale-in">
        <div class="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/50">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center text-teal-400">
              <lucide-icon [img]="SettingsIcon" class="w-5 h-5"></lucide-icon>
            </div>
            <div>
              <h2 class="text-lg font-semibold text-white">AI Service</h2>
              <p class="text-xs text-slate-400">Backend-managed Gemini connection</p>
            </div>
          </div>
          <button (click)="close.emit()" class="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-slate-800 transition-colors">
            <lucide-icon [img]="XIcon" class="w-5 h-5"></lucide-icon>
          </button>
        </div>

        <div class="p-6 space-y-6">
          <div class="p-4 rounded-xl bg-teal-950/30 border border-teal-800/40 text-teal-200 text-sm flex items-start gap-3">
            <lucide-icon [img]="ShieldCheckIcon" class="w-5 h-5 text-teal-400 shrink-0 mt-0.5"></lucide-icon>
            <div class="space-y-1">
              <strong class="font-semibold text-teal-300">Your API key is not stored in this app.</strong>
              <p class="text-teal-200/80 text-xs leading-relaxed">
                Gemini credentials and tutor prompts are configured on the backend. Requests from this app go through the InstaTutor API.
              </p>
            </div>
          </div>

          <div class="space-y-3">
            <button
              type="button"
              [disabled]="isTesting()"
              (click)="runTestConnection()"
              class="px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-teal-300 border border-slate-700 hover:border-teal-500/50 flex items-center gap-1.5 transition-all">
              @if (isTesting()) {
                <div class="w-3.5 h-3.5 border-2 border-teal-400 border-t-transparent rounded-full animate-spin"></div>
                <span>Testing...</span>
              } @else {
                <lucide-icon [img]="ZapIcon" class="w-3.5 h-3.5 text-teal-400"></lucide-icon>
                <span>Test backend connection</span>
              }
            </button>

            @if (testResult(); as result) {
              <div class="p-3 rounded-xl text-xs flex items-center gap-2 animate-fade-in"
                [ngClass]="result.success ? 'bg-emerald-950/60 border border-emerald-500/50 text-emerald-200' : 'bg-rose-950/60 border border-rose-500/50 text-rose-200'">
                @if (result.success) {
                  <lucide-icon [img]="CheckCircle2Icon" class="w-4 h-4 text-emerald-400 shrink-0"></lucide-icon>
                } @else {
                  <lucide-icon [img]="AlertCircleIcon" class="w-4 h-4 text-rose-400 shrink-0"></lucide-icon>
                }
                <span class="font-medium">{{ result.message }}</span>
              </div>
            }
          </div>

          <div class="pt-4 border-t border-slate-800 flex items-center justify-between">
            <span class="text-xs text-slate-500">Need to clear saved sessions?</span>
            <button
              type="button"
              (click)="resetAllData()"
              class="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-900/60 hover:bg-rose-950/40 transition-colors">
              <lucide-icon [img]="Trash2Icon" class="w-3.5 h-3.5"></lucide-icon>
              <span>Reset All Saved Data</span>
            </button>
          </div>
        </div>

        <div class="flex items-center justify-end px-6 py-4 border-t border-slate-800 bg-slate-900/50">
          <button
            type="button"
            (click)="close.emit()"
            class="px-5 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-400 hover:to-emerald-400 text-slate-950 shadow-lg shadow-teal-500/20 transition-all">
            Done
          </button>
        </div>
      </div>
    </div>
  `
})
export class SettingsModalComponent {
  private readonly store = inject(SessionStoreService);
  readonly close = output<void>();

  readonly SettingsIcon = Settings;
  readonly XIcon = X;
  readonly ShieldCheckIcon = ShieldCheck;
  readonly AlertCircleIcon = AlertCircle;
  readonly Trash2Icon = Trash2;
  readonly ZapIcon = Zap;
  readonly CheckCircle2Icon = CheckCircle2;
  readonly isTesting = signal(false);
  readonly testResult = signal<{ success: boolean; message: string } | null>(null);

  async runTestConnection(): Promise<void> {
    this.isTesting.set(true);
    this.testResult.set(null);
    try {
      this.testResult.set(await this.store.testConnection());
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection test failed.';
      this.testResult.set({ success: false, message });
    } finally {
      this.isTesting.set(false);
    }
  }

  resetAllData(): void {
    if (confirm('Are you sure you want to clear all saved sessions?')) {
      this.store.clearSavedData();
      window.location.reload();
    }
  }
}
