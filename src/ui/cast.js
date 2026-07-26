import { IMG } from '../services/tmdb.js';
import { escapeHtml } from '../core/utils.js';
import { icon } from './icons.js';

function getCastKey(member) {
  return member?.id ?? `${member?.name || 'unknown'}_${member?.character || ''}`;
}

function getRoleCharacters(member) {
  if (!Array.isArray(member?.roles)) return [];
  return [...new Set(member.roles.map(role => role?.character).filter(Boolean))];
}

function getCharacterLabel(member) {
  const characters = [...new Set([member?.character, ...getRoleCharacters(member)].filter(Boolean))];
  return characters.join(', ');
}

export function mergeCastMembers(...lists) {
  const merged = new Map();

  for (const member of lists.flat().filter(Boolean)) {
    const key = getCastKey(member);
    const existing = merged.get(key);

    if (!existing) {
      merged.set(key, { ...member });
      continue;
    }

    const allRoles = [
      ...(Array.isArray(existing.roles) ? existing.roles : []),
      ...(Array.isArray(member.roles) ? member.roles : []),
    ];

    const seenRoleKeys = new Set();
    const dedupedRoles = [];

    for (const role of allRoles) {
      const roleKey = `${role?.character || ''}_${role?.credit_id || ''}`;
      if (seenRoleKeys.has(roleKey)) continue;
      seenRoleKeys.add(roleKey);
      dedupedRoles.push(role);
    }

    merged.set(key, {
      ...existing,
      ...member,
      character: existing.character || member.character || '',
      roles: dedupedRoles,
      order: Number.isFinite(existing.order) ? existing.order : member.order,
      total_episode_count: Math.max(existing.total_episode_count || 0, member.total_episode_count || 0),
    });
  }

  return [...merged.values()].sort((a, b) => {
    const aOrder = Number.isFinite(a.order) ? a.order : Number.POSITIVE_INFINITY;
    const bOrder = Number.isFinite(b.order) ? b.order : Number.POSITIVE_INFINITY;

    return aOrder - bOrder
      || (b.total_episode_count || 0) - (a.total_episode_count || 0)
      || (a.name || '').localeCompare(b.name || '');
  });
}

function castCard(member) {
  const profile = member.profile_path ? IMG.profile(member.profile_path, 'w185') : null;
  const character = getCharacterLabel(member);
  const tag = member.id ? 'a' : 'div';
  const href = member.id ? ` href="#/person/${member.id}"` : '';
  const name = escapeHtml(member.name || 'Unknown');

  return `<${tag} class="cast"${href} data-reveal>
    <span class="cast__ph">
      ${profile
        ? `<img src="${profile}" alt="${name}" loading="lazy" decoding="async">`
        : `<span class="noart" style="font-size:22px">${escapeHtml((member.name || '?').slice(0, 1))}</span>`}
    </span>
    <span class="cast__n clamp-2">${name}</span>
    <span class="cast__c clamp-2">${escapeHtml(character || 'Cast')}</span>
  </${tag}>`;
}

export function renderCastSection(title, cast, { limit = 40 } = {}) {
  const members = mergeCastMembers(cast).slice(0, limit);
  if (members.length === 0) return '';

  return `<section class="section">
    <div class="section__head">
      <h2 class="section__title">${escapeHtml(title)}<span class="section__count">${members.length}</span></h2>
    </div>
    <div class="rail-wrap">
      <button type="button" class="rail-nav rail-nav--prev" aria-label="Scroll left">${icon('chevLeft')}</button>
      <div class="cast-rail rail">${members.map(castCard).join('')}</div>
      <button type="button" class="rail-nav rail-nav--next" aria-label="Scroll right">${icon('chevRight')}</button>
    </div>
  </section>`;
}
