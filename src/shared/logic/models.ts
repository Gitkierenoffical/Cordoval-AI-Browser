export interface RawModel {
  id?: string;
  name?: string;
  created?: number;
  supported_parameters?: string[];
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
  pricing?: {
    prompt?: string | number;
    completion?: string | number;
  };
}

export function isFreeModel(model: RawModel): boolean {
  const id = (model.id || '').toLowerCase();
  const name = (model.name || '').toLowerCase();
  if (id.endsWith(':free') || id === 'openrouter/free' || name.includes('(free)')) return true;
  const prompt = Number(model.pricing?.prompt);
  const completion = Number(model.pricing?.completion);
  return Number.isFinite(prompt) && Number.isFinite(completion) && prompt === 0 && completion === 0;
}

function isDatedId(id: string): boolean {
  return /\d{4}-\d{2}-\d{2}/.test(id) || /-\d{4}(?:$|:)/.test(id) || /-\d{8}(?:$|:)/.test(id);
}

function isVariantId(id: string): boolean {
  return /:(batch|free|tee|nitro|floor|exacto)$/i.test(id) || id.startsWith('~');
}

export function chooseDefaultModel(models: RawModel[]): string {
  const usable = models.filter((model) => model.id && !mentionsLlama(model.id, model.name || '') && !isDatedId(model.id) && !isVariantId(model.id));
  const preferred = [
    'anthropic/claude-sonnet-5.6',
    'google/gemini-helium',
    'openai/gpt-6.3-astra',
    'google/gemini-2.5-flash',
    'openai/gpt-4.1-mini',
  ];
  for (const id of preferred) {
    if (usable.some((model) => model.id === id)) return id;
  }
  const newest = [...usable].sort((a, b) => (b.created || 0) - (a.created || 0))[0];
  return newest?.id || '';
}

export function mentionsLlama(id: string, name: string): boolean {
  return `${id} ${name}`.toLowerCase().includes('llama');
}

export function isToolModel(model: RawModel, needsImage: boolean): boolean {
  const id = model.id ?? '';
  const name = model.name ?? '';
  if (!id || mentionsLlama(id, name)) return false;
  const params = model.supported_parameters ?? [];
  if (!params.includes('tools')) return false;
  if (needsImage) {
    const inputs = model.architecture?.input_modalities ?? [];
    if (!inputs.includes('image')) return false;
  }
  return true;
}

export function filterChatModels(models: RawModel[], needsImage: boolean, query = ''): RawModel[] {
  const q = query.trim().toLowerCase();
  return models.filter((model) => {
    if (!isToolModel(model, needsImage)) return false;
    if (!q) return true;
    const hay = `${model.id ?? ''} ${model.name ?? ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function filterVoiceModels(
  models: { id?: string; name?: string }[],
  query = '',
): { id: string; name: string }[] {
  const q = query.trim().toLowerCase();
  return models
    .filter((model) => {
      const id = model.id ?? '';
      const name = model.name ?? '';
      if (!id || mentionsLlama(id, name)) return false;
      if (!q) return true;
      return `${id} ${name}`.toLowerCase().includes(q);
    })
    .map((model) => ({ id: model.id as string, name: model.name || (model.id as string) }));
}
