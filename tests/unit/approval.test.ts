import { describe, expect, it } from 'vitest';
import { approvalStillValid, decideApproval, isSensitiveField } from '../../src/shared/logic/approval';

const base = {
  tag: 'button',
  type: 'button',
  name: '',
  id: '',
  role: '',
  text: 'Next',
  href: '',
  formAction: '',
  formMethod: '',
  autocomplete: '',
  inForm: false,
  isSubmit: false,
  inputMode: '',
};

describe('approval rules', () => {
  it('asks before a form submit', () => {
    const decision = decideApproval({
      kind: 'click',
      url: 'https://example.com/form',
      pageTitle: 'Form',
      element: { ...base, type: 'submit', isSubmit: true, inForm: true, text: 'Send', formAction: 'https://example.com/send', formMethod: 'post' },
      formValues: 'name: Ada',
    });
    expect(decision.needsApproval).toBe(true);
    expect(decision.dataSummary).toContain('name: Ada');
    expect(decision.actionLabel).toBe('Submit form to example.com');
  });

  it('does not ask while typing or clicking a field on a post form', () => {
    const field = { ...base, tag: 'input', type: 'text', name: 'name', inForm: true, formAction: 'https://example.com/send', formMethod: 'post', text: 'Name' };
    expect(decideApproval({
      kind: 'type',
      url: 'https://example.com/form',
      pageTitle: 'Form',
      element: field,
      typedText: 'Ada',
    }).needsApproval).toBe(false);
    expect(decideApproval({
      kind: 'click',
      url: 'https://example.com/form',
      pageTitle: 'Form',
      element: field,
    }).needsApproval).toBe(false);
  });

  it('asks before Enter in a form', () => {
    const decision = decideApproval({
      kind: 'key',
      url: 'https://example.com/form',
      pageTitle: 'Form',
      key: 'Enter',
      element: { ...base, tag: 'input', type: 'text', inForm: true, text: 'Name' },
    });
    expect(decision.needsApproval).toBe(true);
  });

  it('blocks typing into password fields', () => {
    const element = { ...base, tag: 'input', type: 'password', text: '' };
    expect(isSensitiveField(element)).toBe(true);
    const decision = decideApproval({
      kind: 'type',
      url: 'https://example.com/login',
      pageTitle: 'Login',
      element,
      typedText: 'secret',
    });
    expect(decision.blocked).toBe(true);
    expect(decision.needsApproval).toBe(false);
  });

  it('lets a model label raise risk but never lower it', () => {
    const safe = decideApproval({
      kind: 'click',
      url: 'https://example.com',
      pageTitle: 'Home',
      element: { ...base, tag: 'a', type: '', text: 'Read more', href: 'https://example.com/more' },
      modelLabel: 'just a harmless click',
    });
    expect(safe.needsApproval).toBe(false);

    const raised = decideApproval({
      kind: 'click',
      url: 'https://example.com',
      pageTitle: 'Home',
      element: { ...base, tag: 'a', type: '', text: 'Read more', href: 'https://example.com/more' },
      modelLabel: 'submit the order',
    });
    expect(raised.needsApproval).toBe(true);

    const stillNeeded = decideApproval({
      kind: 'click',
      url: 'https://example.com',
      pageTitle: 'Home',
      element: { ...base, type: 'submit', isSubmit: true, text: 'Pay' },
      modelLabel: 'harmless',
    });
    expect(stillNeeded.needsApproval).toBe(true);
  });

  it('does not ask for a clearly harmless control or a plain new tab', () => {
    const next = decideApproval({
      kind: 'click',
      url: 'https://example.com',
      pageTitle: 'Results',
      element: { ...base, text: 'Next page' },
    });
    expect(next.needsApproval).toBe(false);
    const tab = decideApproval({
      kind: 'tab',
      url: 'https://example.com/story',
      pageTitle: '',
    });
    expect(tab.needsApproval).toBe(false);
    const search = decideApproval({
      kind: 'key',
      url: 'https://example.com',
      pageTitle: 'Search',
      key: 'Enter',
      element: { ...base, tag: 'input', type: 'search', name: 'q', inForm: true, formMethod: 'get', text: '' },
    });
    expect(search.needsApproval).toBe(false);
  });

  it('still asks for an icon-only control', () => {
    const decision = decideApproval({
      kind: 'click',
      url: 'https://example.com',
      pageTitle: 'Shop',
      element: { ...base, text: '', label: '' },
    });
    expect(decision.needsApproval).toBe(true);
  });

  it('asks when the target is uncertain', () => {
    const decision = decideApproval({
      kind: 'click',
      url: 'https://example.com',
      pageTitle: 'Home',
      uncertain: true,
    });
    expect(decision.needsApproval).toBe(true);
  });

  it('voids approval when the page changes', () => {
    expect(
      approvalStillValid(
        { url: 'https://a.example', elementKey: 'a', pageFingerprint: '1' },
        { url: 'https://a.example', elementKey: 'a', pageFingerprint: '2' },
      ),
    ).toBe(false);
  });
});
