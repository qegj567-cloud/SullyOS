// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ check: vi.fn(), register: vi.fn(), scheduler: vi.fn(), active: vi.fn(), render: vi.fn(), release: vi.fn(), restore: vi.fn() }));
vi.mock('../App', () => ({ default: () => null }));
vi.mock('../components/DatabaseGuard', () => ({ default: () => null }));
vi.mock('react-dom/client', () => ({ default: { createRoot: () => ({ render: mocks.render }) } }));
vi.mock('./db', () => ({ openDB: vi.fn() }));
vi.mock('./userSpaceData', () => ({ restoreSpaceCatalog: mocks.restore }));
vi.mock('./databaseHealth', () => ({ checkDatabaseReadable: mocks.check, pendingDatabaseLoss: () => null }));
vi.mock('./databaseOpenDiagnostics', () => ({ startDatabaseOpenDiagnostics: vi.fn(), recordDatabaseOpen: vi.fn(), releaseDatabaseDiagnosticPersistence: mocks.release }));
vi.mock('./keepAlive', () => ({ KeepAlive: { init: mocks.register } }));
vi.mock('./vrWorld/scheduler', () => ({ VRScheduler: { resume: mocks.scheduler } }));
vi.mock('./activeMsgRuntime', () => ({ ActiveMsgRuntime: { init: mocks.active } }));
vi.mock('./translateCrashGuard', () => ({ installTranslateCrashGuard: vi.fn() }));
vi.mock('./iosStandalone', () => ({ installIOSStandaloneWorkaround: vi.fn() }));
vi.mock('./iosStatusBarEdge', () => ({ installIOSStatusBarEdge: vi.fn(() => () => {}) }));
vi.mock('./analytics', () => ({ initAnalytics: vi.fn() }));

afterEach(() => {
  document.body.innerHTML = '';
  for (const fn of Object.values(mocks)) fn.mockReset();
  vi.restoreAllMocks();
});

// Several promise hops and the local document store's own open/read sit between the readiness checks and the gated work.
const settle = () => new Promise(resolve => setTimeout(resolve, 100));

/** The readiness promise handed to DatabaseGuard, wherever the guard sits in the startup tree. */
function guardReadiness(): Promise<unknown> {
  let element = mocks.render.mock.calls[0][0];
  while (element && !('readiness' in element.props)) element = element.props.children;
  return element?.props.readiness;
}

async function boot() {
  mocks.restore.mockResolvedValue(undefined);
  vi.resetModules();
  document.body.innerHTML = '<div id="root"></div>';
  await import('../index');
}

it.each(['database', 'SW'])('prepares in parallel when %s is slow, renders immediately and gates background writers on both', async slow => {
  let readable!: () => void, registered!: () => void;
  const readiness = new Promise<void>(resolve => { readable = resolve; });
  mocks.check.mockReturnValue(readiness);
  mocks.register.mockReturnValue(new Promise<void>(resolve => { registered = resolve; }));
  await boot();
  expect(mocks.check).toHaveBeenCalledOnce();
  expect(mocks.register).toHaveBeenCalledOnce();
  expect(mocks.render).toHaveBeenCalledOnce();
  // The guard follows the database check only; it has no dependency on SW readiness.
  let guardSettled = false;
  void guardReadiness().then(() => { guardSettled = true; });
  if (slow === 'database') registered(); else readable();
  await settle();
  expect(guardSettled).toBe(slow === 'SW');
  expect(mocks.scheduler).not.toHaveBeenCalled();
  if (slow === 'database') readable(); else registered();
  await settle();
  expect(guardSettled).toBe(true);
  expect(mocks.scheduler).toHaveBeenCalledOnce();
  expect(mocks.active).toHaveBeenCalledOnce();
  expect(mocks.release).toHaveBeenCalledOnce();
});

it('keeps SW preparation available but does not resume background writers when the archive fails to open', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.check.mockRejectedValue(new DOMException('Index with the same ID already exists', 'UnknownError'));
  await boot();
  expect(mocks.register).toHaveBeenCalledOnce();
  expect(mocks.render).toHaveBeenCalledOnce();
  expect(mocks.release).toHaveBeenCalledOnce();
  expect(mocks.scheduler).not.toHaveBeenCalled();
  expect(mocks.active).not.toHaveBeenCalled();
});

it('does not make rendering wait for a failed SW initializer', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.check.mockResolvedValue(undefined);
  mocks.register.mockRejectedValue(new Error('SW unavailable'));
  await boot();
  expect(mocks.render).toHaveBeenCalledOnce();
  expect(mocks.scheduler).not.toHaveBeenCalled();
});
