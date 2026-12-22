'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const Visemes = require('./pwa/pauline-avatar-visemes.js');
const PaulineAvatar = require('./pwa/pauline-avatar.js');
const PaulineAvatarView = require('./pwa/pauline-avatar-view.js');

const PWA_DIR = path.join(__dirname, 'pwa');
const AVATAR_DIR = path.join(PWA_DIR, 'assets', 'avatar');
const LAYERS_JSON = JSON.parse(fs.readFileSync(path.join(AVATAR_DIR, 'layers.json'), 'utf8'));

function createFakeElement(tagName, ownerDocument) {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  const styleProps = new Map();
  const style = new Proxy(
    {
      setProperty(k, v) {
        styleProps.set(k, v);
      },
      getPropertyValue(k) {
        return styleProps.get(k) || '';
      },
    },
    {
      set(target, prop, value) {
        target[prop] = value;
        return true;
      },
    }
  );
  const el = {
    tagName: tagName.toUpperCase(),
    ownerDocument,
    parentNode: null,
    children,
    className: '',
    textContent: '',
    src: '',
    alt: '',
    style,
    dataset: {},
    classList: {
      _set: new Set(),
      toggle(cls, force) {
        if (force === undefined) {
          if (this._set.has(cls)) {
            this._set.delete(cls);
            return false;
          }
          this._set.add(cls);
          return true;
        }
        if (force) this._set.add(cls);
        else this._set.delete(cls);
        return Boolean(force);
      },
      contains(cls) {
        return this._set.has(cls);
      },
      add(cls) {
        this._set.add(cls);
      },
      remove(cls) {
        this._set.delete(cls);
      },
    },
    setAttribute(name, value) {
      attrs.set(name, String(value));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    appendChild(child) {
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = el;
      children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx >= 0) {
        children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, once: Boolean(opts && opts.once) });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      listeners.set(type, list.filter((entry) => entry.fn !== fn));
    },
    dispatchEvent(type, payload) {
      const list = (listeners.get(type) || []).slice();
      for (const entry of list) {
        if (entry.once) el.removeEventListener(type, entry.fn);
        entry.fn(payload || { type });
      }
    },
  };
  return el;
}

function createFakeDocument() {
  const byId = new Map();
  const doc = {
    hidden: false,
    head: null,
    createElement(tag) {
      const el = createFakeElement(tag, doc);
      const origSetAttr = el.setAttribute;
      el.setAttribute = (k, v) => {
        if (k === 'id') byId.set(String(v), el);
        origSetAttr(k, v);
      };
      return el;
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.head = createFakeElement('head', doc);
  return doc;
}

test('mapping IPA français complet vers les 8 visèmes (y compris nasales décomposées et prosodie)', () => {
  assert.equal(Visemes.mapPhonemeToViseme('m').viseme, 'closed');
  assert.equal(Visemes.mapPhonemeToViseme('b').viseme, 'closed');
  assert.equal(Visemes.mapPhonemeToViseme('p').viseme, 'closed');

  assert.equal(Visemes.mapPhonemeToViseme('f').viseme, 'fv');
  assert.equal(Visemes.mapPhonemeToViseme('v').viseme, 'fv');

  assert.equal(Visemes.mapPhonemeToViseme('a').viseme, 'open');
  assert.equal(Visemes.mapPhonemeToViseme('ɑ̃').viseme, 'open');
  assert.equal(Visemes.mapPhonemeToViseme('ɔ').viseme, 'open');
  assert.equal(Visemes.mapPhonemeToViseme('ɛ').viseme, 'open');

  assert.equal(Visemes.mapPhonemeToViseme('i').viseme, 'ee');
  assert.equal(Visemes.mapPhonemeToViseme('e').viseme, 'ee');
  assert.equal(Visemes.mapPhonemeToViseme('s').viseme, 'ee');
  assert.equal(Visemes.mapPhonemeToViseme('z').viseme, 'ee');

  assert.equal(Visemes.mapPhonemeToViseme('o').viseme, 'oo');
  assert.equal(Visemes.mapPhonemeToViseme('u').viseme, 'oo');
  assert.equal(Visemes.mapPhonemeToViseme('y').viseme, 'oo');
  assert.equal(Visemes.mapPhonemeToViseme('ɔ̃').viseme, 'oo');

  assert.equal(Visemes.mapPhonemeToViseme('ə').viseme, 'mid');
  assert.equal(Visemes.mapPhonemeToViseme('ø').viseme, 'mid');
  assert.equal(Visemes.mapPhonemeToViseme('ɛ̃').viseme, 'mid');
  assert.equal(Visemes.mapPhonemeToViseme('ʁ').viseme, 'mid');

  assert.equal(Visemes.mapPhonemeToViseme('l').viseme, 'ldtn');
  assert.equal(Visemes.mapPhonemeToViseme('d').viseme, 'ldtn');
  assert.equal(Visemes.mapPhonemeToViseme('t').viseme, 'ldtn');
  assert.equal(Visemes.mapPhonemeToViseme('n').viseme, 'ldtn');

  // Fusion des tildes décomposées NFD et allongement 'ː'
  const tokens = Visemes.normalizePhonemeTokens([' ', 'ˈ', 'b', 'ɔ', '\u0303', 'ː', 'ʒ', 'u', 'ʁ', '.', ' ']);
  assert.deepEqual(
    tokens.map((t) => t.symbol),
    ['b', 'ɔ̃', 'ʒ', 'u', 'ʁ']
  );
  assert.equal(tokens[1].lengthBoost, 1.45);
});

test('timeline calée exactement sur [startAtCtx, endAtCtx], sans trou, avec fusion des visèmes consécutifs', () => {
  // "Bonjour maman" en IPA eSpeak-ng approximatif : [b, ɔ̃, ʒ, u, ʁ, ' ', m, a, m, ɑ̃]
  const timeline = Visemes.buildChunkVisemeTimeline(
    [' ', 'b', 'ɔ̃', 'ʒ', 'u', 'ʁ', ' ', 'm', 'a', 'm', 'ɑ̃', '!'],
    10.0,
    12.0
  );
  assert.ok(timeline);
  assert.equal(timeline.startAtCtx, 10.0);
  assert.equal(timeline.endAtCtx, 12.0);
  assert.equal(timeline.entries[0].startAtCtx, 10.0);
  assert.equal(timeline.entries[timeline.entries.length - 1].endAtCtx, 12.0);

  // Continuité stricte et absence de doublons adjacents
  for (let i = 1; i < timeline.entries.length; i += 1) {
    assert.ok(Math.abs(timeline.entries[i].startAtCtx - timeline.entries[i - 1].endAtCtx) < 1e-9);
    assert.notEqual(timeline.entries[i].viseme, timeline.entries[i - 1].viseme);
  }
  const seen = new Set(timeline.entries.map((e) => e.viseme));
  assert.ok(seen.has('closed'));
  assert.ok(seen.has('oo'));
  assert.ok(seen.has('open'));
  assert.ok(seen.has('ee'));
  assert.ok(seen.has('mid'));
});

test('file visemes : pré-planification multi-chunks, pause inter-chunks, purge et annulation par runId', () => {
  const queue = Visemes.createVisemeQueue();
  queue.scheduleChunk(['b', 'a'], 1.0, 2.0, 42);
  queue.scheduleChunk(['f', 'i'], 2.4, 3.0, 42);
  queue.scheduleChunk(['o'], 3.5, 4.0, 99);

  assert.equal(queue.size(), 3);
  assert.equal(queue.sample(0.5).source, 'pause');
  assert.equal(queue.sample(0.5).viseme, 'rest');

  const s1 = queue.sample(1.1);
  assert.equal(s1.active, true);
  assert.equal(s1.source, 'phoneme');
  assert.equal(s1.viseme, 'closed');
  assert.equal(s1.layerId, 'mouth-mbp');

  const s2 = queue.sample(1.8);
  assert.equal(s2.viseme, 'open');
  assert.equal(s2.layerId, 'mouth-open');

  // Pause entre chunk 0 et chunk 1
  const pause = queue.sample(2.2);
  assert.equal(pause.active, true);
  assert.equal(pause.source, 'pause');
  assert.equal(pause.viseme, 'rest');

  const s3 = queue.sample(2.5);
  assert.equal(s3.viseme, 'fv');
  assert.equal(s3.layerId, 'mouth-fv');

  const s4 = queue.sample(2.85);
  assert.equal(s4.viseme, 'ee');
  assert.equal(s4.layerId, 'mouth-ee');

  queue.clear(42);
  assert.equal(queue.size(), 1);
  assert.equal(queue.sample(3.7).viseme, 'oo');

  queue.clear();
  assert.equal(queue.size(), 0);
  assert.equal(queue.sample(3.7).source, 'none');
});

test('tous les 8 calques bouche existent dans layers.json et basculent proprement avec repli si PNG optionnel absent', () => {
  const expectedMouths = [
    ['rest', 'mouth-closed'],
    ['closed', 'mouth-mbp'],
    ['fv', 'mouth-fv'],
    ['open', 'mouth-open'],
    ['ee', 'mouth-ee'],
    ['oo', 'mouth-oo'],
    ['mid', 'mouth-half'],
    ['ldtn', 'mouth-ldtn'],
  ];

  let sumBytes = 0;
  for (const layer of LAYERS_JSON.layers) {
    const p = path.join(AVATAR_DIR, layer.file);
    assert.ok(fs.existsSync(p), `Fichier manquant : ${layer.file}`);
    const sz = fs.statSync(p).size;
    assert.equal(sz, layer.bytes, `Taille divergente pour ${layer.file}`);
    sumBytes += sz;
    if (layer.id.startsWith('mouth-')) {
      assert.equal(layer.width, 188);
      assert.equal(layer.height, 114);
      assert.equal(layer.x, 426);
      assert.equal(layer.y, 468);
    }
  }
  assert.equal(sumBytes, LAYERS_JSON.runtimeTotalBytes);

  const doc = createFakeDocument();
  const container = createFakeElement('div', doc);
  const view = PaulineAvatarView.createAvatarView({
    container,
    document: doc,
    avatarApi: PaulineAvatar,
    manifest: LAYERS_JSON,
  });

  // Tous les 8 visèmes doivent être exclusivement opaques à 1
  for (const [visemeId, layerId] of expectedMouths) {
    view.setViseme(visemeId);
    assert.equal(view.getActiveViseme(), visemeId);
    assert.equal(view.rootElement.getAttribute('data-viseme'), visemeId);
    assert.equal(view.layers[layerId].style.opacity, '1');
    for (const [, otherLayerId] of expectedMouths) {
      if (otherLayerId !== layerId) {
        assert.equal(view.layers[otherLayerId].style.opacity, '0');
      }
    }
  }

  // Si un visème optionnel échoue au chargement -> pas d'erreur globale, repli immédiat sur la bouche de base
  view.layers['mouth-oo'].dispatchEvent('error');
  assert.equal(view.getLoadState().failed, 0);
  view.setViseme('oo');
  assert.equal(view.layers['mouth-oo'].style.opacity, '0');
  assert.equal(view.layers['mouth-open'].style.opacity, '1');

  view.setViseme('auto');
  assert.equal(view.rootElement.getAttribute('data-viseme'), 'none');
  view.destroy();
});

test('piper-worker.js expose phonemesPerChunk de façon purement additive sans modifier ONNX ni phoneme_id_map', () => {
  const workerSrc = fs.readFileSync(path.join(PWA_DIR, 'piper-worker.js'), 'utf8');
  assert.ok(workerSrc.includes('parsedPhonemesPerLine'));
  assert.ok(workerSrc.includes('phonemesPerChunk'));
  assert.ok(workerSrc.includes('modelConfig.phoneme_id_map'));
  assert.ok(workerSrc.includes('ortSession.run(feeds)'));
  assert.ok(workerSrc.includes("input: inputTensor"));
  assert.ok(workerSrc.includes("input_lengths: lengthsTensor"));
  assert.ok(workerSrc.includes("scales: scalesTensor"));
});

test('pauline-voice-mode.js pilote les 8 visèmes via getVoiceVisemeState(), se replie sur RMS et garde le buste stable', () => {
  const voiceSrc = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  assert.ok(voiceSrc.includes('getVoiceVisemeState'));
  assert.ok(voiceSrc.includes('applyAvatarViseme'));
  assert.ok(voiceSrc.includes('headSwayXMaxPx: 0'));
  assert.ok(voiceSrc.includes('headTiltMaxDeg: 0'));
  assert.ok(voiceSrc.includes('tiltScale: 0'));

  const appSrc = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  assert.ok(appSrc.includes('scheduleVoiceVisemeChunk('));
  assert.ok(appSrc.includes('getVoiceVisemeState: () => getVoiceVisemeState()'));
  assert.ok(appSrc.includes('clearVoiceVisemeQueue('));

  const htmlSrc = fs.readFileSync(path.join(PWA_DIR, 'index.html'), 'utf8');
  assert.ok(htmlSrc.includes('<script src="pauline-avatar-visemes.js" defer></script>'));

  // Test comportemental rapide du module chargé dans un contexte VM
  const sandbox = {
    window: { location: { search: '?avatar=1' } },
    document: createFakeDocument(),
    PaulineAvatar,
    PaulineAvatarView,
    PaulineAvatarVisemes: Visemes,
    console,
    setTimeout,
    clearTimeout,
  };
  sandbox.window.PaulineAvatar = PaulineAvatar;
  sandbox.window.PaulineAvatarView = PaulineAvatarView;
  sandbox.window.PaulineAvatarVisemes = Visemes;
  vm.createContext(sandbox);
  vm.runInContext(voiceSrc, sandbox, { filename: 'pauline-voice-mode.js' });
  assert.ok(sandbox.window.PaulineVoiceMode);
});
