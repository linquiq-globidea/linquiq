import { test, expect } from '@playwright/test';

test.describe('Linquiq Core Features', () => {

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      class MockWorker {
        onmessage: ((ev: MessageEvent) => any) | null = null;
        onerror: ((ev: ErrorEvent) => any) | null = null;

        constructor(_url: string | URL, _options?: WorkerOptions) {
          // Whisper worker emits { status: 'init' } on startup so TranscribeButton sends { type: 'load' }
          setTimeout(() => {
            this.onmessage?.({ data: { status: 'init' } } as MessageEvent);
          }, 15);
        }

        postMessage(data: any) {
          if (!data || typeof data !== 'object') return;

          if (data.type === 'load') {
            setTimeout(() => {
              this.onmessage?.({ data: { status: 'ready' } } as MessageEvent);
            }, 15);
          } else if (data.type === 'generate') {
            setTimeout(() => {
              this.onmessage?.({ data: { status: 'chunk', text: 'Mocked RAG answer.' } } as MessageEvent);
            }, 15);
            setTimeout(() => {
              this.onmessage?.({ data: { status: 'complete', text: 'Mocked RAG answer.' } } as MessageEvent);
            }, 30);
          } else if (data.type === 'transcribe') {
            setTimeout(() => {
              this.onmessage?.({ data: { status: 'transcribing' } } as MessageEvent);
            }, 10);
            setTimeout(() => {
              this.onmessage?.({ data: { status: 'complete', text: 'Mock transcript text' } } as MessageEvent);
            }, 25);
          }
        }

        terminate() {}
        addEventListener() {}
        removeEventListener() {}
        dispatchEvent() { return true; }
      }

      window.Worker = MockWorker as any;

      // Mock AudioContext so decodeAudioForTransformers succeeds with any mock payload
      class MockAudioContext {
        constructor(_options?: any) {}
        decodeAudioData(_buffer: ArrayBuffer) {
          return Promise.resolve({
            getChannelData: () => new Float32Array(16000),
          });
        }
      }
      window.AudioContext = MockAudioContext as any;
      (window as any).webkitAudioContext = MockAudioContext;
    });

    // Populates the dashboard with test files (Note + Recording)
    await page.route('**/api/files', async route => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          json: { 
            data: [
              { id: 'test-1', name: '2026 AI Expo.txt', type: 'txt', createdAt: new Date().toISOString() },
              { id: 'audio-1', name: 'Memo.webm', type: 'webm', createdAt: new Date().toISOString() }
            ] 
          }
        });
      } else {
        await route.continue();
      }
    });

    // Mocks file content stream ( used by NoteView AND decodeAudioForTransformers!!! )
    await page.route('**/api/files/content/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'text/plain',
        body: 'Mocked file contents for preview and audio decode.'
      });
    });

    await page.goto('/dashboard');
    await page.waitForSelector('input[type="search"]');
  });

  test('Semantic Search successfully debounces and returns hybrid results', async ({ page }) => {
    await page.route('**/api/files/search?q=*', async route => {
      await route.fulfill({
        status: 200,
        json: {
          data: [{
            file: { id: 'test-1', name: '2026 AI Expo.txt', type: 'txt', createdAt: new Date().toISOString() },
            matchedIn: 'content',
            snippet: 'Discussed the future of graph databases.'
          }]
        }
      });
    });

    const searchInput = page.locator('input[type="search"]');
    await searchInput.fill('conference notes');
    
    await expect(page.locator('.filelist-search-hit-row')).toBeVisible();
    await expect(page.locator('.filelist-search-hit-name')).toContainText('2026 AI Expo');
  });

  test('GraphRAG triggers on asymmetric queries and streams response', async ({ page }) => {
    await page.route('**/api/files/ask', async route => {
      await route.fulfill({
        status: 200,
        json: {
          contextBlock: "[Source 1: 2026 AI Expo]...",
          sources: [{ id: 'test-1', name: '2026 AI Expo.txt', type: 'txt' }]
        }
      });
    });

    const searchInput = page.locator('input[type="search"]');
    await searchInput.fill('What was discussed at the AI Expo?');

    await expect(page.getByText('Mocked RAG answer.')).toBeVisible();
    
    const sourceButton = page.locator('button', { hasText: '[1] 2026 AI Expo' });
    await expect(sourceButton).toBeVisible();
  });

  test('Speech to Text processes audio and creates a linked Note', async ({ page }) => {
    await page.route('**/api/files/upload-helper', async route => {
      await route.fulfill({
        status: 200,
        json: { urls: ['http://localhost:3000/mock-s3-put'], keys: ['mock-key'], contentTypes: ['text/plain'] }
      });
    });

    await page.route('**/mock-s3-put', async route => {
      await route.fulfill({ status: 200, body: 'ok' });
    });

    await page.route('**/api/files/verify', async route => {
      await route.fulfill({
        status: 201,
        json: { data: [{ id: 'new-transcript-id', name: 'Transcript.txt', type: 'txt' }], message: "All files" }
      });
    });

    await page.route('**/api/files/connect', async route => {
      await route.fulfill({
        status: 200,
        json: { okay: true, message: "Linq created", data: { linq: { id: 'mocked-linq', name: 'Audio Transcription', type: 'linq' } } }
      });
    });

    await page.route('**/api/files/link', async route => {
      await route.fulfill({ status: 200, json: { okay: true } });
    });

    // Clicks "Peek" on the Recording row
    const recordingRow = page.locator('.row', { hasText: 'Memo.webm' }).first();
    await recordingRow.getByRole('button', { name: /Peek/i }).click();

    // Waits for the button to be enabled ("Transcribe Audio") and click it
    const transcribeBtn = page.getByRole('button', { name: 'Transcribe Audio' });
    await expect(transcribeBtn).toBeEnabled();
    await transcribeBtn.click();

    // Verifies transcript text and completion status appear
    await expect(page.getByText('Mock transcript text')).toBeVisible();
    await expect(page.getByText('Saved & Linqed!')).toBeVisible();
  });

  test('Suggested Linking returns semantic matches and successfully creates edges', async ({ page }) => {
    await page.route('**/api/files/*/suggested', async route => {
      await route.fulfill({
        status: 200,
        json: {
          suggestions: [{ id: 'suggest-1', name: 'Vendor Contacts.pdf', type: 'pdf', score: 0.95 }]
        }
      });
    });

    let linkCreated = false;
    await page.route('**/api/files/link', async route => {
      linkCreated = true;
      await route.fulfill({ status: 200, json: { message: "Linked" } });
    });

    // Clicks "Peek" on the Note row
    const noteRow = page.locator('.row', { hasText: '2026 AI Expo' }).first();
    await noteRow.getByRole('button', { name: /Peek/i }).click();

    // Verifies Suggested Connections and "+ Link" button render
    await expect(page.getByText('Suggested Connections')).toBeVisible();
    await expect(page.getByText('Vendor Contacts.pdf')).toBeVisible();

    const linkButton = page.getByRole('button', { name: '+ Link' });
    await linkButton.click();

    // Verifies edge creation request fired and suggestion was removed from UI
    await expect(page.getByText('Vendor Contacts.pdf')).toBeHidden();
    expect(linkCreated).toBe(true);
  });
});