import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MemoryFileSystem } from '../core/filesystem/MemoryFileSystem';
import { startAutoSave } from './autoSave';
import { AUTO_SAVE_DELAY_MS, parseAutoSaveMode, useAutoSave } from './autoSavePreference';
import { useDocStore, workspaceManager } from './store/DocStore';
import { askToLeave } from './unsavedChanges';

vi.mock('./unsavedChanges', () => ({ askToLeave: vi.fn() }));

const ask = vi.mocked(askToLeave);
let fileSystem: MemoryFileSystem;
let stop: () => void;
let fakeWindow: EventTarget;
/** `vi.waitFor` avance l'horloge simulée : lui laisser dépasser le délai. */
const WAIT = { timeout: AUTO_SAVE_DELAY_MS * 5 };
let fakeDocument: EventTarget & { visibilityState: string };

beforeEach(async () => {
  vi.useFakeTimers();
  ask.mockReset();

  // Les tests tournent sous Node : juste ce qu'il faut de `window` et `document`.
  fakeWindow = Object.assign(new EventTarget(), {
    setTimeout: (handler: () => void, delay: number) => setTimeout(handler, delay),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  });
  fakeDocument = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);

  fileSystem = new MemoryFileSystem('memory://autosave', { 'a.md': '# A', 'b.md': '# B' });
  workspaceManager.attach('autosave', fileSystem);
  useAutoSave.setState({ mode: 'off' });
  useDocStore.setState({ open: null, draft: '', persisted: '', conflict: null, status: null });
  await useDocStore.getState().openNote('autosave', 'a.md');
  stop = startAutoSave();
});

afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('préférence de sauvegarde automatique', () => {
  it('est désactivée par défaut et ignore les valeurs inconnues', () => {
    expect(parseAutoSaveMode(null)).toBe('off');
    expect(parseAutoSaveMode('n’importe quoi')).toBe('off');
    expect(parseAutoSaveMode('afterDelay')).toBe('afterDelay');
    expect(parseAutoSaveMode('onWindowChange')).toBe('onWindowChange');
  });
});

describe('sauvegarde automatique', () => {
  it('n’écrit rien quand elle est désactivée', async () => {
    useDocStore.getState().setDraft('# A modifié');

    await vi.advanceTimersByTimeAsync(AUTO_SAVE_DELAY_MS * 5);
    fakeWindow.dispatchEvent(new Event('blur'));
    await vi.advanceTimersByTimeAsync(10);

    expect(await fileSystem.read('a.md')).toBe('# A');
  });

  it('enregistre après le délai, sans message', async () => {
    useAutoSave.getState().choose('afterDelay');
    useDocStore.getState().setDraft('# A modifié');

    await vi.advanceTimersByTimeAsync(AUTO_SAVE_DELAY_MS - 100);
    expect(await fileSystem.read('a.md')).toBe('# A');

    await vi.waitFor(async () => expect(await fileSystem.read('a.md')).toBe('# A modifié'), WAIT);
    expect(useDocStore.getState().persisted).toBe('# A modifié');
    expect(useDocStore.getState().status).toBeNull();
  });

  it('enregistre le brouillon en attente dès qu’on l’active', async () => {
    useDocStore.getState().setDraft('# A modifié');
    useAutoSave.getState().choose('afterDelay');

    await vi.waitFor(async () => expect(await fileSystem.read('a.md')).toBe('# A modifié'), WAIT);
  });

  it('en mode fenêtre, attend que la fenêtre perde le focus', async () => {
    useAutoSave.getState().choose('onWindowChange');
    useDocStore.getState().setDraft('# A modifié');

    await vi.advanceTimersByTimeAsync(AUTO_SAVE_DELAY_MS * 5);
    expect(await fileSystem.read('a.md')).toBe('# A');

    fakeWindow.dispatchEvent(new Event('blur'));
    await vi.waitFor(async () => expect(await fileSystem.read('a.md')).toBe('# A modifié'), WAIT);
  });

  it('n’écrase jamais un fichier modifié ailleurs', async () => {
    useAutoSave.getState().choose('afterDelay');
    await fileSystem.write('a.md', '# A modifié ailleurs');
    useDocStore.getState().setDraft('# A modifié');

    await vi.waitFor(() => expect(useDocStore.getState().conflict).not.toBeNull(), WAIT);
    expect(await fileSystem.read('a.md')).toBe('# A modifié ailleurs');
  });

  it('enregistre sans demander en changeant de note', async () => {
    useAutoSave.getState().choose('onWindowChange');
    useDocStore.getState().setDraft('# A modifié');

    await useDocStore.getState().openNote('autosave', 'b.md');

    expect(ask).not.toHaveBeenCalled();
    expect(await fileSystem.read('a.md')).toBe('# A modifié');
    expect(useDocStore.getState().open?.path).toBe('b.md');
  });

  it('pose la question si l’enregistrement bute sur un conflit', async () => {
    useAutoSave.getState().choose('onWindowChange');
    useDocStore.getState().setDraft('# A modifié');
    await fileSystem.write('a.md', '# A modifié ailleurs');
    ask.mockResolvedValue('cancel');

    await useDocStore.getState().openNote('autosave', 'b.md');

    expect(ask).toHaveBeenCalledWith('a.md');
    expect(useDocStore.getState().open?.path).toBe('a.md');
    expect(useDocStore.getState().draft).toBe('# A modifié');
  });
});
