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

  test('Inline file renaming sends PATCH and updates the row title', async ({ page }) => {
    let patchedName = '';
    await page.route('**/api/files/test-1', async (route) => {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as { name: string };
        patchedName = body.name;
        await route.fulfill({
          status: 200,
          json: { okay: true, name: body.name },
        });
      } else {
        await route.continue();
      }
    });

    const noteRow = page.locator('.row', { hasText: '2026 AI Expo' }).first();
    await noteRow.getByRole('button', { name: /Rename 2026 AI Expo/i }).click();

    const renameInput = page.getByRole('textbox', { name: /Rename 2026 AI Expo/i });
    await renameInput.fill('Keynote Takeaways');
    await renameInput.press('Enter');

    await expect(page.locator('.row', { hasText: 'Keynote Takeaways' })).toBeVisible();
    expect(patchedName).toBe('Keynote Takeaways.txt');
  });

  test('Filtering by file type narrows the file list and clears cleanly', async ({ page }) => {
    await page.getByRole('button', { name: 'Open filters' }).click();
    await page.getByLabel('Recording').check();

    await expect(page.locator('.row', { hasText: 'Memo.webm' })).toBeVisible();
    await expect(page.locator('.row', { hasText: '2026 AI Expo' })).toBeHidden();

    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.locator('.row', { hasText: '2026 AI Expo' })).toBeVisible();
  });

  test('Selecting a file enables DeleteButton and removes the row on delete', async ({ page }) => {
    let deletedId = '';
    await page.route('**/api/files/test-1', async (route) => {
      if (route.request().method() === 'DELETE') {
        deletedId = 'test-1';
        await route.fulfill({
          status: 200,
          json: { okay: true, message: 'Successfully deleted files' },
        });
      } else {
        await route.continue();
      }
    });

    const deleteBtn = page.locator('button.but.delete');
    await expect(deleteBtn).toBeDisabled();

    const noteRow = page.locator('.row', { hasText: '2026 AI Expo' }).first();
    await noteRow.locator('input[type="checkbox"]').check();

    await expect(deleteBtn).toBeEnabled();
    await expect(deleteBtn).toContainText('1');
    await deleteBtn.click();

    await expect(page.locator('.row', { hasText: '2026 AI Expo' })).toBeHidden();
    await expect(deleteBtn).toBeDisabled();
    expect(deletedId).toBe('test-1');
  });

  test('Switching to Graph View loads graph data and opens Cluster Observer', async ({ page }) => {
    await page.route('**/api/graph?clusters=true', async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          data: {
            clusters: [
              {
                clusterId: 'linq-1',
                centroidName: 'Expo Bundle',
                clusterType: 'linq_bundle',
                createdAt: new Date().toISOString(),
                memberCount: 2,
                memberIds: ['linq-1', 'test-1'],
                typeBreakdown: [{ type: 'txt', count: 1 }, { type: 'linq', count: 1 }],
              },
            ],
            unlinkedCount: 1,
            unlinkedMembers: [{ id: 'audio-1', name: 'Memo.webm', type: 'webm' }],
          },
        },
      });
    });

    await page.route('**/api/graph', async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          data: {
            nodes: [
              { id: 'test-1', name: '2026 AI Expo.txt', type: 'txt', createdAt: new Date().toISOString(), creator_email: 'test@example.com' },
              { id: 'audio-1', name: 'Memo.webm', type: 'webm', createdAt: new Date().toISOString(), creator_email: 'test@example.com' },
            ],
            links: [],
          },
        },
      });
    });

    await page.getByRole('button', { name: 'Graph View', exact: true }).click();
    await expect(page.getByRole('button', { name: 'List View' })).toBeVisible();

    await page.getByRole('button', { name: 'Observe Clusters (AQL)' }).click();
    await expect(page.getByText('Observed Graph Clusters (1)')).toBeVisible();
    await expect(page.getByText('Expo Bundle')).toBeVisible();
    await expect(page.getByText('Unlinked Files: 1 items')).toBeVisible();
  });

  test('Editing an existing note loads content and saves via PATCH', async ({ page }) => {
    let patchPayload: { content?: string; name?: string } = {};
    await page.route('**/api/files/test-1', async (route) => {
      if (route.request().method() === 'PATCH') {
        patchPayload = route.request().postDataJSON() as { content?: string; name?: string };
        await route.fulfill({
          status: 200,
          json: {
            okay: true,
            name: patchPayload.name ?? '2026 AI Expo.txt',
            description: 'Updated expo summary',
          },
        });
      } else {
        await route.continue();
      }
    });

    const noteRow = page.locator('.row', { hasText: '2026 AI Expo' }).first();
    await noteRow.getByRole('button', { name: /Edit 2026 AI Expo/i }).click();

    const titleInput = page.getByLabel('Note title');
    await expect(titleInput).toHaveValue('2026 AI Expo');
    await titleInput.fill('2026 AI Expo Final');

    const editor = page.locator('.tiptap');
    await expect(editor).toContainText('Mocked file contents');
    await editor.click();
    await page.keyboard.type(' — Updated');

    await page.getByRole('button', { name: 'Save Changes' }).click();

    await expect(page.locator('.row', { hasText: '2026 AI Expo Final' })).toBeVisible();
    expect(patchPayload.name).toBe('2026 AI Expo Final.txt');
    expect(patchPayload.content).toContain('Updated');
  });
});