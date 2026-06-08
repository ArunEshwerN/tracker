import { IMG } from '../api.js';
import { escapeHtml } from '../utils.js';

const FALLBACK_PROFILE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'%3E%3Crect fill='%23252530' width='80' height='80'/%3E%3Ctext x='40' y='45' text-anchor='middle' fill='%2375758a' font-size='24'%3E?%3C/text%3E%3C/svg%3E";

function getCastKey(member) {
  return member?.id ?? `${member?.name || 'unknown'}_${member?.character || ''}`;
}

function getRoleCharacters(member) {
  if (Array.isArray(member?.roles)) {
    return [...new Set(member.roles.map(role => role?.character).filter(Boolean))];
  }
  return [];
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

    const existingRoles = Array.isArray(existing.roles) ? existing.roles : [];
    const memberRoles = Array.isArray(member.roles) ? member.roles : [];
    const allRoles = [...existingRoles, ...memberRoles];
    const dedupedRoles = [];
    const seenRoleKeys = new Set();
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
    return aOrder - bOrder || (b.total_episode_count || 0) - (a.total_episode_count || 0) || (a.name || '').localeCompare(b.name || '');
  });
}

export function renderCastSection(title, cast) {
  const members = mergeCastMembers(cast);
  if (members.length === 0) return '';

  return `<div class="detail-section"><div class="detail-section__title">${escapeHtml(title)}</div>
    <div class="cast-grid">${members.map(member => {
      const profile = member.profile_path ? IMG.profile(member.profile_path) : FALLBACK_PROFILE;
      const character = getCharacterLabel(member);
      const cardTag = member.id ? 'a' : 'div';
      const hrefAttr = member.id ? ` href="#/person/${member.id}"` : '';
      return `<${cardTag} class="cast-card"${hrefAttr}>
        <img src="${profile}" alt="${escapeHtml(member.name || 'Unknown cast member')}">
        <div class="cast-card__name">${escapeHtml(member.name || 'Unknown')}</div>
        <div class="cast-card__char">${escapeHtml(character || 'Cast')}</div>
      </${cardTag}>`;
    }).join('')}</div></div>`;
}
