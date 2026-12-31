interface OverlayApi {
  onShow: (handler: (payload: any) => void) => void;
  reply: (payload: unknown) => Promise<unknown>;
}

const api = (window as unknown as { cordovalOverlay: OverlayApi }).cordovalOverlay;
const root = document.getElementById('overlay-root') as HTMLElement;
const title = document.getElementById('overlay-title') as HTMLElement;
const body = document.getElementById('overlay-body') as HTMLElement;
const detail = document.getElementById('overlay-detail') as HTMLElement;
const still = document.getElementById('overlay-still') as HTMLImageElement;
const confirmBtn = document.getElementById('overlay-confirm') as HTMLButtonElement;
const cancelBtn = document.getElementById('overlay-cancel') as HTMLButtonElement;

let current: any = null;

api.onShow((payload) => {
  current = payload;
  if (payload.theme) document.documentElement.dataset.theme = payload.theme;
  root.hidden = false;
  title.textContent = payload.title || '';
  body.textContent = payload.body || '';
  if (payload.still) {
    still.hidden = false;
    still.src = payload.still;
  } else {
    still.hidden = true;
    still.removeAttribute('src');
  }
  if (payload.detail) {
    detail.hidden = false;
    detail.textContent = payload.detail;
  } else {
    detail.hidden = true;
    detail.textContent = '';
  }
  confirmBtn.textContent = payload.confirmLabel || 'OK';
  cancelBtn.textContent = payload.cancelLabel || 'Cancel';
  const blockDefault = payload.defaultAction === 'block';
  confirmBtn.classList.toggle('primary', !blockDefault);
  cancelBtn.classList.toggle('primary', blockDefault);
  if (blockDefault) {
    cancelBtn.setAttribute('aria-default', 'true');
    confirmBtn.removeAttribute('aria-default');
    cancelBtn.focus();
  } else {
    cancelBtn.removeAttribute('aria-default');
    if (payload.kind === 'approval') cancelBtn.focus();
    else confirmBtn.focus();
  }
});

confirmBtn.addEventListener('click', () => {
  const id = current?.approval?.id || current?.permission?.id || current?.certificate?.id;
  void api.reply({
    kind: current?.kind,
    id,
    value: 'allow',
    url: current?.signin?.url,
  });
  root.hidden = true;
});

cancelBtn.addEventListener('click', () => {
  const id = current?.approval?.id || current?.permission?.id || current?.certificate?.id;
  void api.reply({
    kind: current?.kind,
    id,
    value: 'deny',
    url: current?.signin?.url,
  });
  root.hidden = true;
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    cancelBtn.click();
    return;
  }
  if (event.key === 'Enter' && current?.defaultAction === 'block' && document.activeElement !== confirmBtn) {
    event.preventDefault();
    cancelBtn.click();
  }
});
