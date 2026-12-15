/**
 * Alias de workspace (#63) : un nom choisi par l'utilisateur, affiché à la
 * place du nom du dossier — utile quand plusieurs workspaces s'appellent `docs`.
 */
import type { WorkspaceDescriptor } from './types';

/** Nom affiché d'un workspace : son alias s'il en a un, sinon le nom du dossier. */
export function workspaceDisplayName(workspace: Pick<WorkspaceDescriptor, 'name' | 'alias'>): string {
  return workspace.alias || workspace.name;
}

/** Noms acceptés comme préfixe de lien pour ce workspace, en minuscules. */
export function workspaceLinkNames(workspace: Pick<WorkspaceDescriptor, 'name' | 'alias'>): string[] {
  const names = [workspace.name.toLowerCase()];
  if (workspace.alias) names.push(workspace.alias.toLowerCase());
  return names;
}

/** Le workspace désigné par un préfixe de lien, via son nom ou son alias. */
export function findWorkspaceByLinkName<T extends Pick<WorkspaceDescriptor, 'name' | 'alias'>>(
  workspaces: T[],
  hint: string,
): T | undefined {
  const needle = hint.trim().toLowerCase();
  return (
    workspaces.find((workspace) => workspace.name.toLowerCase() === needle) ??
    workspaces.find((workspace) => workspace.alias?.toLowerCase() === needle)
  );
}

export const MAX_WORKSPACE_ALIAS_LENGTH = 40;

export type AliasValidation = { ok: true; alias: string | undefined } | { ok: false; error: string };

/**
 * Valide l'alias saisi pour un workspace (#63).
 *
 * Un alias vide efface l'alias : le workspace reprend le nom de son dossier.
 * L'alias sert aussi de préfixe de lien (`[[Alias:page]]`) : il ne peut donc ni
 * contenir les caractères de la syntaxe des liens, ni reprendre le nom ou
 * l'alias d'un autre workspace, ce qui rendrait ces liens ambigus.
 */
export function validateWorkspaceAlias(
  input: string,
  workspaceId: string,
  workspaces: Pick<WorkspaceDescriptor, 'id' | 'name' | 'alias'>[],
): AliasValidation {
  const alias = input.trim().replace(/\s+/g, ' ');
  const self = workspaces.find((workspace) => workspace.id === workspaceId);

  // Vide, ou identique au nom du dossier : pas d'alias.
  if (!alias || (self && alias === self.name)) return { ok: true, alias: undefined };

  if (alias.length > MAX_WORKSPACE_ALIAS_LENGTH) {
    return { ok: false, error: `${MAX_WORKSPACE_ALIAS_LENGTH} caractères maximum.` };
  }
  if (/[:[\]|#]/.test(alias)) {
    return { ok: false, error: 'Les caractères : [ ] | # sont réservés aux liens.' };
  }

  const needle = alias.toLowerCase();
  const clash = workspaces.find(
    (workspace) => workspace.id !== workspaceId && workspaceLinkNames(workspace).includes(needle),
  );
  if (clash) {
    return { ok: false, error: `« ${alias} » est déjà le nom d'un autre workspace.` };
  }

  return { ok: true, alias };
}
