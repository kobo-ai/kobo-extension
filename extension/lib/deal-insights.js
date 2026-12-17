// Only suggest explicit claims in this deal's saved text. Nothing is written until review.
const money = String.raw`(?:[$€£]\s*|(?:USD|EUR|GBP)\s+)\d+(?:[.,]\d+)*(?:\s*(?:million|billion|thousand|[kmb]))?\b`;
const metrics = [
  ['Round size', new RegExp('\\b(?:raising|seeking|round size(?: is)?)[:\\s]+(' + money + ')', 'i')],
  ['Revenue', new RegExp('(' + money + '\\s+(?:in\\s+)?(?:ARR|MRR|annual recurring revenue|monthly recurring revenue|revenue)\\b)', 'i')],
  ['Revenue', new RegExp('\\b((?:ARR|MRR|annual recurring revenue|monthly recurring revenue|revenue)(?: is| of| stands at)?[:\\s]+' + money + ')', 'i')],
  ['Runway', /\brunway(?: is| of)?[:\s]+(\d+(?:\.\d+)?\s+months?)\b/i],
  ['Runway', /\b(\d+(?:\.\d+)?\s+months?)\s+(?:of\s+)?(?:cash\s+)?runway\b/i],
  ['Traction', /\b(\d[\d,]*\s+(?:paying customers|paid pilots|paying accounts|active users))\b/i],
  ['Customer evidence', /\b(\d[\d,]*\s+(?:paying customers|paid pilots|paying accounts|signed contracts))\b/i],
];
const uncertain = /\b(?:no|not|never|without|forecast\w*|expect\w*|projected|target\w*|goal|estimate\w*|could|would|may|if|plan\w*|potential|previous\w*|was|were|last year|by 20\d\d|up to|less than|more than|competitor\w*)\b|\?|n['’]t\b/i;

export function suggestionsFor(deal, stages) {
  const available = new Set(stages.flatMap(stage => stage.fields.filter(name => !deal.points?.[stage.id]?.[name])));
  const results = new Map();
  function add(name, value, note, quote) {
    if (!available.has(name) || !value || value.length > 200 || /^(?:unknown|none|n\/a|tbd|[-–—])$/i.test(value)) return;
    const matches = results.get(name) || [];
    if (matches.length >= 3 || matches.some(m => m.value.toLowerCase() === value.toLowerCase())) return;
    matches.push({ value, note, quote });
    results.set(name, matches);
  }
  for (const note of deal.notes) {
    for (const line of note.text.split(/\r?\n/)) {
      const explicit = line.length <= 240 && line.match(/^\s*(?:[-*]\s*)?([^:]{2,30}):\s*(.+?)\s*$/);
      if (explicit) {
        const name = [...available].find(n => n.toLowerCase() === explicit[1].trim().toLowerCase());
        if (name && !uncertain.test(explicit[2])) {
          add(name, explicit[2], note, line.trim());
          continue;
        }
      }
      for (const quote of line.split(/(?<=[.!?;])\s+/)) {
        if (quote.length > 350 || uncertain.test(quote)) continue;
        for (const [name, pattern] of metrics) {
          if (!available.has(name)) continue;
          const match = pattern.exec(quote);
          if (match) add(name, match[1], note, quote.trim());
        }
      }
    }
  }
  return results;
}
