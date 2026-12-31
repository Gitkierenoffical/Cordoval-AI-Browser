import { describe, expect, it } from 'vitest';
import { validControlId, scriptData } from '../../src/shared/logic/ids';
import { assistantMayOpen, isPrivateHost } from '../../src/shared/logic/urls';
import { addCost, emptyCost, wouldExceedLimit } from '../../src/shared/logic/cost';
import { decideApproval, isSensitiveField } from '../../src/shared/logic/approval';
import { validateBackup } from '../../src/shared/logic/backup';
import { chooseSpeechFormat } from '../../src/shared/logic/speech';
import { clickScript, enterScript, fingerprintScript, inspectScript, snapshotScript, typeScript } from '../../src/main/page-tools';
import { isTelemetryRequest } from '../../src/shared/logic/approval';

const field = {
  tag: 'input',
  type: 'text',
  name: '',
  id: 'code',
  role: '',
  text: '',
  href: '',
  formAction: '',
  formMethod: '',
  autocomplete: '',
  inForm: false,
  isSubmit: false,
  inputMode: '',
};

describe('control ids', () => {
  it('accepts only snapshot ids and refuses crafted values', () => {
    expect(validControlId('c1')).toBe(true);
    expect(validControlId('c12')).toBe(true);
    expect(validControlId('c1"]); window.__pwned = true; //')).toBe(false);
    expect(validControlId('')).toBe(false);
    expect(clickScript('c1"]);alert(1)//')).toContain('bad-id');
    expect(typeScript('nope', 'hello')).toContain('bad-id');
    expect(enterScript('c1<script>')).toContain('bad-id');
    expect(inspectScript('x')).toContain('bad-id');
    expect(clickScript('c3')).toContain('"id":"c3"');
    expect(clickScript('c3')).not.toContain('c3"]');
  });

  it('passes typed text as JSON data', () => {
    const script = typeScript('c2', '</script><script>window.__pwned=true</script>');
    expect(script).toContain(scriptData({ id: 'c2', text: '</script><script>window.__pwned=true</script>' }));
    expect(script).not.toContain('</script>');
  });
});

describe('private addresses', () => {
  it('blocks private and odd IP forms without blocking ordinary names', () => {
    expect(isPrivateHost('127.0.0.1')).toBe(true);
    expect(isPrivateHost('127.0.0.2')).toBe(true);
    expect(isPrivateHost('0.0.0.0')).toBe(true);
    expect(isPrivateHost('10.1.2.3')).toBe(true);
    expect(isPrivateHost('100.64.0.1')).toBe(true);
    expect(isPrivateHost('192.168.1.9')).toBe(true);
    expect(isPrivateHost('169.254.169.254')).toBe(true);
    expect(isPrivateHost('::1')).toBe(true);
    expect(isPrivateHost('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateHost('2130706433')).toBe(true);
    expect(isPrivateHost('0x7f000001')).toBe(true);
    expect(isPrivateHost('127.1')).toBe(true);
    expect(isPrivateHost('fdic.gov')).toBe(false);
    expect(isPrivateHost('fcbarcelona.com')).toBe(false);
    expect(isPrivateHost('example.com')).toBe(false);
    expect(isPrivateHost('localhost.')).toBe(true);
    expect(assistantMayOpen('http://127.0.0.2/', new Set()).allowed).toBe(false);
    expect(assistantMayOpen('https://fdic.gov/', new Set()).allowed).toBe(true);
  });
});

describe('approval gaps', () => {
  it('blocks a field identified only by a separate label', () => {
    const element = { ...field, label: 'One-time code' };
    expect(isSensitiveField(element)).toBe(true);
    expect(decideApproval({ kind: 'type', url: 'https://example.com', pageTitle: '', element, typedText: '123456' }).blocked).toBe(true);
  });

  it('asks for non-English, icon and scripted buttons, Enter, tabs and action addresses', () => {
    expect(decideApproval({
      kind: 'click',
      url: 'https://shop.example',
      pageTitle: 'Shop',
      element: { ...field, tag: 'button', type: 'button', text: 'Comprar', id: '' },
    }).needsApproval).toBe(true);
    expect(decideApproval({
      kind: 'click',
      url: 'https://shop.example',
      pageTitle: 'Shop',
      element: { ...field, tag: 'button', type: 'button', text: '', id: '' },
    }).needsApproval).toBe(true);
    expect(decideApproval({
      kind: 'key',
      url: 'https://shop.example',
      pageTitle: 'Search',
      key: 'Enter',
      element: { ...field, inForm: false },
    }).needsApproval).toBe(true);
    expect(decideApproval({ kind: 'tab', url: 'https://example.com', pageTitle: '' }).needsApproval).toBe(false);
    expect(decideApproval({ kind: 'tab', url: 'https://shop.example/checkout', pageTitle: '' }).needsApproval).toBe(true);
    expect(decideApproval({ kind: 'navigate', url: 'https://shop.example/checkout?confirm=1', pageTitle: '' }).needsApproval).toBe(true);
    expect(decideApproval({ kind: 'download', url: 'https://example.com/setup.exe', pageTitle: '', downloadName: 'setup.exe' }).needsApproval).toBe(true);
    expect(decideApproval({ kind: 'upload', url: 'https://example.com', pageTitle: '', element: { ...field, type: 'file' } }).needsApproval).toBe(true);
  });
});

describe('cost and speech', () => {
  it('keeps a known sum after an unknown cost and still applies the limit', () => {
    const total = addCost({ known: false, usd: 0.5, note: 'partial' }, { known: true, usd: 0.6, note: '' });
    expect(total.usd).toBeCloseTo(1.1);
    expect(total.known).toBe(false);
    expect(wouldExceedLimit(total, 1)).toBe(true);
    expect(addCost(emptyCost(), { known: true, usd: 0.2, note: '' }).usd).toBe(0.2);
  });

  it('chooses a format the model lists', () => {
    expect(chooseSpeechFormat(['pcm', 'wav'])).toBe('wav');
    expect(chooseSpeechFormat(['pcm'])).toBe('pcm');
    expect(chooseSpeechFormat(['mp3', 'pcm'])).toBe('mp3');
  });

  it('refuses a backup that names a Llama model', () => {
    const result = validateBackup({
      format: 'cordoval-ai-browser-backup',
      version: 1,
      bookmarks: [],
      history: [],
      jobs: [],
      settings: { chatModel: 'meta/llama-3.1-70b' },
    });
    expect(result.ok).toBe(false);
  });

  it('keeps an existing control id and checks hidden form values', () => {
    const snapshot = snapshotScript(0);
    expect(snapshot).toContain('data-cordoval-id');
    expect(snapshot).toContain('__cordovalSeq');
    expect(snapshot).toContain("const existing = el.getAttribute('data-cordoval-id')");
    expect(fingerprintScript()).toContain('field.value');
    expect(fingerprintScript()).toContain("type + ':' + name + '=' + value");
    expect(inspectScript('c1')).toContain('aria-labelledby');
    expect(isTelemetryRequest('https://example.com/analytics/collect', 'xhr')).toBe(true);
    expect(isTelemetryRequest('https://example.com/checkout', 'xhr')).toBe(false);
  });
});
