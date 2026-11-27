// Client-side prescription text & OCR parser (runs in browser without backend dependency).

export const TIME_SLOT_PRESETS = [
  { value: '07:00', label: 'Before breakfast (7:00 am)' },
  { value: '08:00', label: 'Morning (8:00 am)' },
  { value: '13:00', label: 'Afternoon (1:00 pm)' },
  { value: '18:00', label: 'Evening (6:00 pm)' },
  { value: '20:00', label: 'Night / Dinner (8:00 pm)' },
  { value: '21:00', label: 'Bedtime (9:00 pm)' }
];

export const DEFAULT_TIMES_BY_FREQUENCY = {
  1: ['08:00'],
  2: ['08:00', '20:00'],
  3: ['08:00', '13:00', '21:00'],
  4: ['07:00', '12:00', '17:00', '21:00']
};

export const SAMPLE_PRESCRIPTIONS = [
  {
    id: 'sample-1',
    label: 'Sample 1: BP + Diabetes Rx',
    text: [
      'Amlodipine 5mg (BP tablet) - 1 tab - 1-0-0 (Morning)',
      'Metformin 500mg (Sugar tablet) - 1 tab - 1-0-1 (Morning, Night)',
      'Vitamin D3 60K - 1 cap - 0-1-0 (Afternoon)'
    ].join('\n')
  },
  {
    id: 'sample-2',
    label: 'Sample 2: 3-Dose Fever + Calcium Add-on',
    text: [
      'Paracetamol 500mg - 1 tab - TDS (Morning, Afternoon, Night)',
      'Calcium 500mg - 1 tab - 0-0-1 (Bedtime)'
    ].join('\n')
  }
];

const HEADER_NOISE_RE =
  /^(rx|dr\.?|doctor|clinic|hospital|patient|name|age|sex|date|address|phone|mob|signature|diagnosis|advice|follow\s*up)\b/i;

function normalize24hTime(matchStr) {
  const m = matchStr.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? m[2] : '00';
  const meridiem = (m[3] || '').toLowerCase();

  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23 || Number(minute) > 59) return null;

  return `${String(hour).padStart(2, '0')}:${minute}`;
}

function extractTimesFromLine(line) {
  const found = [];

  // 1. Check 1-0-1 / 1-1-1 / 1-1-1-1 standard Indian prescription notation
  const dashPattern = line.match(/\b([012])\s*-\s*([012])\s*-\s*([012])(?:\s*-\s*([012]))?\b/);
  if (dashPattern) {
    const slots = dashPattern[4] !== undefined
      ? ['07:00', '12:00', '17:00', '21:00']
      : ['08:00', '13:00', '21:00'];
    const counts = dashPattern.slice(1, dashPattern[4] !== undefined ? 5 : 4);
    counts.forEach((val, idx) => {
      if (Number(val) > 0) found.push(slots[idx]);
    });
    if (found.length > 0) return found;
  }

  // 2. Check explicit clock times like 8:00 am, 21:00, 9 pm
  const clockMatches = [...line.matchAll(/\b\d{1,2}(?::\d{2})\s*(?:am|pm)?\b|\b\d{1,2}\s*(?:am|pm)\b/gi)];
  clockMatches.forEach((cm) => {
    const parsed = normalize24hTime(cm[0]);
    if (parsed && !found.includes(parsed)) found.push(parsed);
  });
  if (found.length > 0) return found;

  // 3. Check frequency abbreviations (QID, TDS/TID, BD/BID, OD, HS)
  if (/\b(qid|4\s*times|four\s*times)\b/i.test(line)) return [...DEFAULT_TIMES_BY_FREQUENCY[4]];
  if (/\b(tds|tid|thrice|3\s*times|three\s*times)\b/i.test(line)) return [...DEFAULT_TIMES_BY_FREQUENCY[3]];
  if (/\b(bd|bid|twice|2\s*times|two\s*times)\b/i.test(line)) return [...DEFAULT_TIMES_BY_FREQUENCY[2]];
  if (/\b(hs|bedtime|night\s*only)\b/i.test(line)) return ['21:00'];

  // 4. Check time-of-day words
  if (/\b(morning|breakfast|subah)\b/i.test(line)) found.push('08:00');
  if (/\b(afternoon|lunch|noon|dopahar)\b/i.test(line)) found.push('13:00');
  if (/\b(evening|shaam)\b/i.test(line)) found.push('18:00');
  if (/\b(night|dinner|raat)\b/i.test(line) && !found.includes('21:00')) found.push('21:00');

  if (found.length > 0) return found;

  // 5. OD / once daily or fallback default
  return ['08:00'];
}

function extractDoseAmount(line) {
  const qtyMatch = line.match(/\b(\d+(?:\/\d+)?(?:\.\d+)?\s*(?:tab(?:let)?s?|cap(?:sule)?s?|ml|drops?|puff|spoon))\b/i);
  if (qtyMatch) return qtyMatch[1].replace(/\s+/g, ' ').trim();
  return '1 tablet';
}

function cleanMedicineName(line) {
  let name = line
    .replace(/^\s*(?:\d+[.)]|[-•*])\s*/, '')
    .replace(/\b(?:tab(?:let)?\.?|cap(?:sule)?\.?|syrup|syp\.?)\s+/i, '')
    .replace(/\b([012])\s*-\s*([012])\s*-\s*([012])(?:\s*-\s*([012]))?\b/g, '')
    .replace(/\b(od|bd|bid|tds|tid|qid|hs|sos|once daily|twice daily|thrice daily)\b/gi, '')
    .replace(/\b\d+(?:\/\d+)?(?:\.\d+)?\s*(?:tab(?:let)?s?|cap(?:sule)?s?|ml|drops?|puff|spoon)\b/gi, '')
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, '')
    .replace(/\b\d{1,2}:\d{2}\b/g, '')
    .replace(/\b(morning|afternoon|evening|night|bedtime|breakfast|lunch|dinner|before food|after food|after meal|before meal|daily)\b/gi, '')
    .replace(/[(),-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return name;
}

export function parsePrescriptionText(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const items = [];

  lines.forEach((line, idx) => {
    if (HEADER_NOISE_RE.test(line)) return;
    if (/^\d{8,}$/.test(line.replace(/[\s+-]/g, ''))) return;

    const medicine = cleanMedicineName(line);
    if (!medicine || medicine.length < 2) return;

    const times = extractTimesFromLine(line).slice(0, 4);
    const doseAmount = extractDoseAmount(line);

    items.push({
      id: `rx-${Date.now()}-${idx}`,
      medicine,
      doseAmount,
      times
    });
  });

  return items;
}

export async function extractPrescriptionFromFile(file, { onProgress } = {}) {
  if (!file) {
    return { ok: false, rawText: '', items: [], message: 'No file selected.' };
  }

  const nameLower = (file.name || '').toLowerCase();
  const isText =
    file.type.startsWith('text/') ||
    nameLower.endsWith('.txt') ||
    nameLower.endsWith('.csv') ||
    nameLower.endsWith('.json');

  if (isText) {
    const rawText = await file.text();
    const items = parsePrescriptionText(rawText);
    return {
      ok: items.length > 0,
      rawText,
      items,
      message:
        items.length > 0
          ? `Found ${items.length} medicine${items.length > 1 ? 's' : ''} from file.`
          : 'Could not detect medicine lines in this file. You can edit or paste the text below.'
    };
  }

  if (file.type === 'application/pdf' || nameLower.endsWith('.pdf')) {
    return {
      ok: false,
      rawText: '',
      items: [],
      message:
        'Browser OCR supports printed image photos (JPG/PNG) or TXT files. For a PDF, upload a screenshot/photo or paste the prescription text below.'
    };
  }

  if (!file.type.startsWith('image/')) {
    return {
      ok: false,
      rawText: '',
      items: [],
      message: 'Unsupported file type. Please upload a JPG/PNG photo or TXT file.'
    };
  }

  try {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
          onProgress(Math.round(m.progress * 100));
        }
      }
    });

    const imageUrl = URL.createObjectURL(file);
    try {
      const result = await worker.recognize(imageUrl);
      const rawText = result?.data?.text || '';
      const items = parsePrescriptionText(rawText);

      return {
        ok: items.length > 0,
        rawText,
        items,
        message:
          items.length > 0
            ? `Extracted ${items.length} medicine${items.length > 1 ? 's' : ''} from prescription image.`
            : 'Image scanned, but handwriting/text was unclear. Review or paste lines below.'
      };
    } finally {
      URL.revokeObjectURL(imageUrl);
      await worker.terminate();
    }
  } catch (err) {
    return {
      ok: false,
      rawText: '',
      items: [],
      message: `Could not scan image (${err?.message || 'OCR error'}). You can paste prescription text or try a sample below.`
    };
  }
}

// Convert grouped setup medicine cards ({ medicine, doseAmount, times[] })
// into flat Shared-Contract Dose templates ({ id, medicine, dose_amount, time }).
export function expandMedicineGroupsToDoses(groups) {
  const result = [];
  (groups || []).forEach((group, gIdx) => {
    const medName = (group.medicine || '').trim();
    if (!medName) return;
    const doseAmt = (group.doseAmount || '1 tablet').trim();
    const times = (group.times && group.times.length > 0 ? group.times : ['08:00']).filter(Boolean);

    times.forEach((time, tIdx) => {
      result.push({
        id: group.doseIds?.[tIdx] || `dose-${Date.now()}-${gIdx}-${tIdx}`,
        medicine: medName,
        dose_amount: doseAmt,
        time
      });
    });
  });
  return result;
}

// Group flat Shared-Contract Dose templates back into multi-dose cards for SetupView editing.
export function groupDosesForSetup(flatMedicines) {
  const map = new Map();

  (flatMedicines || []).forEach((item, idx) => {
    const medName = (item.medicine || '').trim();
    if (!medName) return;
    const doseAmt = (item.dose_amount || '1 tablet').trim();
    const key = `${medName.toLowerCase()}__${doseAmt.toLowerCase()}`;

    if (!map.has(key)) {
      map.set(key, {
        id: `group-${idx}-${medName.toLowerCase().replace(/\W+/g, '')}`,
        medicine: medName,
        doseAmount: doseAmt,
        times: [],
        doseIds: []
      });
    }

    const entry = map.get(key);
    entry.times.push(item.time || '08:00');
    entry.doseIds.push(item.id);
  });

  return Array.from(map.values());
}
