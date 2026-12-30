export interface RawModel {
  id?: string;
  name?: string;
  supported_parameters?: string[];
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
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
