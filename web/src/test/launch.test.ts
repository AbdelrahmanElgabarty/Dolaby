import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../store/useAuthStore';

const user = { id: 7, name: 'Ali', email: 'ali@example.com' };
const ok = () => new Response(JSON.stringify({ token: 't', user }), { status: 200 });
const fail = (status: number) => new Response('', { status });
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

function serve(refresh: () => Promise<Response> | Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL) =>
      String(url) === '/auth/refresh' ? refresh() : new Response('{}', { status: 200 })
    )
  );
}

describe('launch with a saved session', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    localStorage.setItem('dolaby.user', JSON.stringify(user));
    useAuthStore.setState({ status: 'booting', user: null, account: null, accessToken: null });
  });

  it('shows the closet before the server answers', async () => {
    let release!: (r: Response) => void;
    serve(() => new Promise<Response>((r) => (release = r)));
    const boot = useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('authenticated');
    release(ok());
    await boot;
    expect(useAuthStore.getState().accessToken).toBe('t');
  });

  it('stays in the closet when offline', async () => {
    serve(offline);
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('goes to login and forgets the user when sign-in is rejected', async () => {
    serve(() => fail(401));
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(localStorage.getItem('dolaby.user')).toBeNull();
  });

  it('goes to login on a server error, as before', async () => {
    serve(() => fail(500));
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(localStorage.getItem('dolaby.user')).not.toBeNull();
  });

  it('goes to login when offline with no saved session', async () => {
    localStorage.clear();
    serve(offline);
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe('anonymous');
  });

  it('stays signed out if the user signs out while the server is still answering', async () => {
    let release!: (r: Response) => void;
    serve(() => new Promise<Response>((r) => (release = r)));
    const boot = useAuthStore.getState().bootstrap();
    const out = useAuthStore.getState().logout();
    release(ok());
    await Promise.all([boot, out]);
    expect(useAuthStore.getState().status).toBe('anonymous');
    expect(localStorage.getItem('dolaby.user')).toBeNull();
  });
});
