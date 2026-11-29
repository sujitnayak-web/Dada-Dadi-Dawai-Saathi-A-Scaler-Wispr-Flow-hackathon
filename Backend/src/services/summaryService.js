/**
 * summaryService: a short, family-friendly summary of today's medicines.
 * Example: "Dadi took 2 of 3 medicines today. The 9 PM tablet is pending."
 */
'use strict';

/** "21:00" -> "9 PM", "08:30" -> "8:30 AM". */
function formatShortTime(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return String(hhmm || '');
  const h = Number(m[1]);
  const mins = m[2] === '00' ? '' : `:${m[2]}`;
  return `${h % 12 || 12}${mins} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** ["8 AM"] -> "8 AM"; ["8 AM","1 PM"] -> "8 AM and 1 PM"; three+ -> "a, b and c". */
function joinList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** "The 8 AM and 1 PM tablets were missed." */
function tabletSentence(doses, singularVerb, pluralVerb) {
  const times = joinList(doses.map((x) => formatShortTime(x.time_hhmm)));
  return doses.length === 1
    ? `The ${times} tablet ${singularVerb}.`
    : `The ${times} tablets ${pluralVerb}.`;
}

const byTime = (a, b) => String(a.time_hhmm).localeCompare(String(b.time_hhmm));

/**
 * @param {{repo?, now?:Date}} deps
 * @returns {{text:string, counts:object, pendingDoses:object[]}}
 */
function buildSummary(deps = {}) {
  const repo = deps.repo || require('../db/repo');
  const nowDate = deps.now instanceof Date ? deps.now : new Date();

  const doses = (repo.getTodayDoses(nowDate.toISOString()) || []).slice().sort(byTime);
  const pick = (status) => doses.filter((x) => x.status === status);

  const taken = pick('taken');
  const pending = pick('pending');
  const noResponse = pick('no_response');
  const missed = pick('missed');

  const counts = {
    total: doses.length,
    taken: taken.length,
    pending: pending.length,
    no_response: noResponse.length,
    missed: missed.length,
  };

  let who = 'Dadi';
  if (typeof repo.getSenior === 'function') {
    const senior = repo.getSenior();
    if (senior && senior.name) who = senior.name;
  }

  // Headline
  const parts = [];
  if (counts.total === 0) {
    parts.push('No medicines are scheduled for today.');
  } else if (counts.taken === counts.total) {
    parts.push(counts.total === 1 ? `${who} took the medicine today.` : `${who} took all ${counts.total} medicines today.`);
  } else if (counts.taken === 0) {
    parts.push(`${who} has not taken any of the ${counts.total} medicines yet.`);
  } else {
    parts.push(`${who} took ${counts.taken} of ${counts.total} medicines today.`);
  }

  // Details
  if (pending.length) parts.push(tabletSentence(pending, 'is pending', 'are pending'));
  if (noResponse.length) parts.push(tabletSentence(noResponse, 'had no response', 'had no response'));
  if (missed.length) parts.push(tabletSentence(missed, 'was missed', 'were missed'));

  return {
    text: parts.join(' '),
    counts,
    // Still waiting: not yet taken and not yet missed.
    pendingDoses: doses.filter((x) => x.status === 'pending' || x.status === 'no_response'),
  };
}

module.exports = { buildSummary, formatShortTime };