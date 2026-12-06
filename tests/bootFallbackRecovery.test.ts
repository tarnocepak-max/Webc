import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function extractBootGuardScript(html: string): string {
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const bootScript = matches.find(m => m[1].includes('showBootFallback'));
  assert.ok(bootScript, 'Expected boot fallback script inside index.html');
  return bootScript[1];
}

function createMockBootDom() {
  const listeners: Record<string, Array<(ev: any) => void>> = {};
  const elementsById = new Map<string, any>();

  const makeNode = (tagName = 'DIV'): any => {
    const node: any = {
      tagName,
      id: '',
      style: { cssText: '' },
      children: [] as any[],
      parentNode: null as any,
      _innerHTML: '',
      _textContent: '',
      get childElementCount() {
        return this.children.length;
      },
      appendChild(child: any) {
        child.parentNode = this;
        this.children.push(child);
        if (child.id) elementsById.set(child.id, child);
        return child;
      },
      removeChild(child: any) {
        this.children = this.children.filter((c: any) => c !== child);
        child.parentNode = null;
        if (child.id) elementsById.delete(child.id);
        return child;
      },
      set innerHTML(val: string) {
        this._innerHTML = val;
        if (val.includes('id="mj-boot-err-detail"')) {
          elementsById.set('mj-boot-err-detail', makeNode('DIV'));
        }
        if (val.includes('id="mj-boot-reload-btn"')) {
          elementsById.set('mj-boot-reload-btn', makeNode('BUTTON'));
        }
      },
      get innerHTML() {
        return this._innerHTML;
      },
      set textContent(val: string) {
        this._textContent = val;
      },
      get textContent() {
        return this._textContent;
      }
    };
    return node;
  };

  const root = makeNode('DIV');
  root.id = 'root';
  elementsById.set('root', root);

  let reloaded = 0;
  const sessionStore = new Map<string, string>([
    ['morajaws_chunk_preload_reload_guard', '{"attempts":1}']
  ]);

  const win: any = {
    location: {
      href: 'https://morajaws-main-jkwest.vercel.app/',
      origin: 'https://morajaws-main-jkwest.vercel.app',
      reload() {
        reloaded++;
      }
    },
    sessionStorage: {
      getItem: (k: string) => sessionStore.get(k) ?? null,
      setItem: (k: string, v: string) => sessionStore.set(k, v),
      removeItem: (k: string) => sessionStore.delete(k)
    },
    addEventListener(type: string, fn: (ev: any) => void) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    }
  };

  const doc: any = {
    getElementById: (id: string) => elementsById.get(id) ?? null,
    createElement: (tag: string) => makeNode(tag.toUpperCase())
  };

  const context = vm.createContext({
    window: win,
    document: doc,
    URL
  });

  return {
    root,
    win,
    doc,
    elementsById,
    sessionStore,
    getReloaded: () => reloaded,
    dispatch(type: string, ev: any) {
      for (const fn of listeners[type] || []) {
        fn(ev);
      }
    },
    run(script: string) {
      vm.runInContext(script, context);
    }
  };
}

test('index.html boot guard ignores non-fatal <link>, <img>, and external third-party <script> errors', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  const script = extractBootGuardScript(html);
  const env = createMockBootDom();
  env.run(script);

  // 1. Google Fonts <link> stylesheet failure on slow mobile network must NOT trigger fallback
  env.dispatch('error', {
    target: {
      tagName: 'LINK',
      href: 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans',
      getAttribute: (k: string) =>
        k === 'href' ? 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans' : null
    }
  });
  assert.equal(env.root.childElementCount, 0);

  // 2. Favicon / Apple touch icon <link> failure must NOT trigger fallback
  env.dispatch('error', {
    target: {
      tagName: 'LINK',
      href: 'https://morajaws-main-jkwest.vercel.app/favicon.ico',
      getAttribute: (k: string) => (k === 'href' ? '/favicon.ico' : null)
    }
  });
  assert.equal(env.root.childElementCount, 0);

  // 3. Google Identity Services external <script> failure must NOT trigger fallback
  env.dispatch('error', {
    target: {
      tagName: 'SCRIPT',
      src: 'https://accounts.google.com/gsi/client',
      getAttribute: (k: string) => (k === 'src' ? 'https://accounts.google.com/gsi/client' : null)
    }
  });
  assert.equal(env.root.childElementCount, 0);

  // 4. Opaque third-party 'Script error.' without app filename must NOT trigger fallback
  env.dispatch('error', {
    message: 'Script error.',
    filename: ''
  });
  assert.equal(env.root.childElementCount, 0);

  // 5. Benign AbortError rejection during startup must NOT trigger fallback
  env.dispatch('unhandledrejection', {
    reason: { name: 'AbortError', message: 'The operation was aborted' }
  });
  assert.equal(env.root.childElementCount, 0);
});

test('index.html boot guard catches fatal app script failures, displays diagnostic detail, clears chunk guard on reload, and cleans up once booted', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  const script = extractBootGuardScript(html);
  const env = createMockBootDom();
  env.run(script);

  // Fatal failure loading same-origin /assets/*.js script BEFORE React mounts
  env.dispatch('error', {
    target: {
      tagName: 'SCRIPT',
      src: 'https://morajaws-main-jkwest.vercel.app/assets/index-abc123.js',
      getAttribute: (k: string) => (k === 'src' ? '/assets/index-abc123.js' : null)
    }
  });

  assert.equal(env.root.childElementCount, 1);
  const detailEl = env.elementsById.get('mj-boot-err-detail');
  assert.ok(detailEl);
  assert.match(detailEl.textContent, /Gagal memuat modul skrip: \/assets\/index-abc123\.js/);

  // Clicking reload clears chunk reload guard and triggers window.location.reload()
  const reloadBtn = env.elementsById.get('mj-boot-reload-btn');
  assert.ok(reloadBtn && typeof reloadBtn.onclick === 'function');
  reloadBtn.onclick();
  assert.equal(env.sessionStore.has('morajaws_chunk_preload_reload_guard'), false);
  assert.equal(env.getReloaded(), 1);

  // When React mounts and calls __MORAJAWS_MARK_BOOTED__(), any boot fallback is removed
  env.win.__MORAJAWS_MARK_BOOTED__();
  assert.equal(env.win.__MORAJAWS_BOOTED__, true);
  assert.equal(env.elementsById.has('mj-boot-fallback'), false);

  // Post-boot errors must NOT render the boot fallback
  env.dispatch('error', {
    message: 'Late non-boot error',
    filename: 'https://morajaws-main-jkwest.vercel.app/assets/chunk.js'
  });
  assert.equal(env.elementsById.has('mj-boot-fallback'), false);
});

test('Built dist/index.html and dist/assets/*.js reference valid existing local assets in dist/', () => {
  const distIndexPath = path.join(process.cwd(), 'dist', 'index.html');
  assert.ok(fs.existsSync(distIndexPath), 'Expected dist/index.html to exist after build');
  const distHtml = fs.readFileSync(distIndexPath, 'utf8');

  const localRefs = [
    ...distHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)
  ].map(m => m[1]);
  assert.ok(localRefs.length >= 2, 'Expected built dist/index.html to reference local /assets/* files');

  for (const ref of localRefs) {
    const diskPath = path.join(process.cwd(), 'dist', ref.replace(/^\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing built asset referenced by dist/index.html: ${ref}`);
  }

  // Ensure Vite chunks never reference purged/missing sibling chunks (e.g. backupDownloadService-*.js)
  const assetsDir = path.join(process.cwd(), 'dist', 'assets');
  const jsFiles = fs.readdirSync(assetsDir).filter(f => f.endsWith('.js'));
  assert.ok(jsFiles.length >= 5, 'Expected code-split JS chunks in dist/assets');

  for (const jsFile of jsFiles) {
    const content = fs.readFileSync(path.join(assetsDir, jsFile), 'utf8');
    const relImports = [
      ...content.matchAll(/(?:from|import)\s*\(?["'](\.\/[^"']+\.(?:js|css))["']\)?/g),
      ...content.matchAll(/["'](assets\/[A-Za-z0-9_.-]+\.(?:js|css))["']/g)
    ].map(m => m[1]);

    for (const rel of relImports) {
      const targetPath = rel.startsWith('assets/')
        ? path.join(process.cwd(), 'dist', rel)
        : path.join(assetsDir, rel.replace(/^\.\//, ''));
      assert.ok(fs.existsSync(targetPath), `Chunk ${jsFile} references missing asset ${rel}`);
    }
  }
});
