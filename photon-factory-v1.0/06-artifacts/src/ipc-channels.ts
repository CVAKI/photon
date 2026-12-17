// Shared IPC contract. Used by main (validation) and preload (typed bridge).
export type AgentEvent =
  | { type: 'token'; sessionId: string; text: string }
  | { type: 'tool_call'; sessionId: string; callId: string; name: string; args: unknown }
  | { type: 'tool_result'; sessionId: string; callId: string; ok: boolean; output: string }
  | { type: 'approval_request'; sessionId: string; requestId: string; action: string; risk: 'approval'; reason: string }
  | { type: 'key_switched'; provider: string; fromKey: string; toKey: string; reason: string }
  | { type: 'done'; sessionId: string }
  | { type: 'error'; sessionId: string; message: string };

export interface PhotonApi {
  term: {
    create(o: { shell?: 'powershell' | 'cmd'; cwd?: string; agent?: boolean }): Promise<{ id: string }>;
    write(id: string, data: string): void;
    resize(id: string, cols: number, rows: number): void;
    onData(cb: (id: string, data: string) => void): () => void;
  };
  agent: {
    send(sessionId: string, text: string): Promise<void>;
    stop(sessionId: string): void;
    onEvent(cb: (e: AgentEvent) => void): () => void;
    respondApproval(requestId: string, decision: 'approve' | 'deny' | 'always'): void;
  };
  provider: {
    saveKey(p: { provider: ProviderId; label: string; key: string }): Promise<{ keyId: string; models: ModelInfo[] }>;
    listKeys(): Promise<KeyInfo[]>;
    models(provider: ProviderId): Promise<ModelInfo[]>;
    setChain(chain: Target[]): Promise<void>;
  };
}

export type ProviderId = 'anthropic' | 'openai' | 'openrouter' | 'groq' | 'venice' | 'ollama';
export interface ModelInfo { id: string; name?: string; contextWindow?: number; tools?: boolean; vision?: boolean }
export interface KeyInfo { keyId: string; provider: ProviderId; label: string; masked: string; state: 'healthy' | 'cooling' | 'exhausted' | 'dead'; lastError?: string; usedTokens: number }
export interface Target { provider: ProviderId; model: string }
