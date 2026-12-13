import React from 'react';
import { Utensils, Package } from 'lucide-react';

export interface ParsedFoodGroups {
  morning: string[];
  lunch: string[];
  dinner: string[];
  notes: string[];
}

export function parseFoodDisplayGroups(raw?: string | null): ParsedFoodGroups {
  const result: ParsedFoodGroups = { morning: [], lunch: [], dinner: [], notes: [] };
  const text = String(raw || '').trim();
  if (!text) return result;

  const tagRegex = /(Morning|Lunch|Dinner)\s*:\s*/gi;
  const matches: Array<{ meal: 'morning' | 'lunch' | 'dinner'; start: number; contentStart: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(text)) !== null) {
    matches.push({
      meal: match[1].toLowerCase() as 'morning' | 'lunch' | 'dinner',
      start: match.index,
      contentStart: match.index + match[0].length,
    });
  }

  if (matches.length === 0) {
    result.notes.push(text);
    return result;
  }

  const leading = text.slice(0, matches[0].start).replace(/[\s,]+$/g, '').trim();
  if (leading) result.notes.push(leading);

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : text.length;
    const rawSegment = text
      .slice(cur.contentStart, nextStart)
      .replace(/^[\s,]+|[\s,]+$/g, '')
      .trim();
    if (!rawSegment) continue;
    if (!result[cur.meal].some((x) => x.toLowerCase() === rawSegment.toLowerCase())) {
      result[cur.meal].push(rawSegment);
    }
  }

  return result;
}

export function parseStoreDisplayItems(raw?: string | null): string[] {
  const text = String(raw || '').trim();
  if (!text) return [];
  const items: string[] = [];
  let current = '';
  let parenDepth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') parenDepth += 1;
    else if (ch === ')' && parenDepth > 0) parenDepth -= 1;

    if ((ch === ',' || ch === '\n') && parenDepth === 0) {
      const cleaned = current.trim();
      if (cleaned && !items.some((x) => x.toLowerCase() === cleaned.toLowerCase())) {
        items.push(cleaned);
      }
      current = '';
    } else {
      current += ch;
    }
  }

  const last = current.trim();
  if (last && !items.some((x) => x.toLowerCase() === last.toLowerCase())) {
    items.push(last);
  }
  return items;
}

interface Props {
  foodRequired?: boolean;
  foodDetails?: string | null;
  storeRequired?: boolean;
  storeDetails?: string | null;
}

export const RequisitionFoodStoreSummary: React.FC<Props> = ({
  foodRequired,
  foodDetails,
  storeRequired,
  storeDetails,
}) => {
  const showFood = Boolean(foodRequired && foodDetails && foodDetails.trim());
  const showStore = Boolean(storeRequired && storeDetails && storeDetails.trim());
  if (!showFood && !showStore) return null;

  const foodGroups = showFood ? parseFoodDisplayGroups(foodDetails) : null;
  const storeItems = showStore ? parseStoreDisplayItems(storeDetails) : [];

  const mealRows: Array<{ label: string; emoji: string; items: string[] }> = foodGroups
    ? [
        { label: 'Morning', emoji: '🌅', items: foodGroups.morning },
        { label: 'Lunch', emoji: '🍱', items: foodGroups.lunch },
        { label: 'Dinner', emoji: '🌙', items: foodGroups.dinner },
      ].filter((r) => r.items.length > 0)
    : [];

  return (
    <div className="space-y-2 text-[11px]">
      {showFood && foodGroups && (
        <div className="p-2.5 rounded-xl bg-amber-50/75 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-amber-800 dark:text-amber-300 font-bold">
            <span className="inline-flex items-center gap-1.5">
              <Utensils className="w-3.5 h-3.5 shrink-0" />
              <span>Food / Catering Requested</span>
            </span>
            {mealRows.length > 0 && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200">
                {mealRows.reduce((n, r) => n + r.items.length, 0)} items
              </span>
            )}
          </div>

          {mealRows.length > 0 && (
            <div className="space-y-1">
              {mealRows.map((row) => (
                <div key={row.label} className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-amber-900 dark:text-amber-200 min-w-[74px]">
                    {row.emoji} {row.label}:
                  </span>
                  {row.items.map((item, idx) => (
                    <span
                      key={`${row.label}-${idx}`}
                      className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/80 border border-amber-200 dark:border-amber-800/70 text-slate-800 dark:text-amber-100 font-medium"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}

          {foodGroups.notes.length > 0 && (
            <p className="text-amber-900 dark:text-amber-200 whitespace-pre-wrap">
              {foodGroups.notes.join(' ')}
            </p>
          )}
        </div>
      )}

      {showStore && (
        <div className="p-2.5 rounded-xl bg-indigo-50/75 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-indigo-800 dark:text-indigo-300 font-bold">
            <span className="inline-flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 shrink-0" />
              <span>Store / Logistics Items</span>
            </span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200">
              {storeItems.length} {storeItems.length === 1 ? 'item' : 'items'}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {storeItems.map((item, idx) => (
              <span
                key={`store-${idx}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/80 border border-indigo-200 dark:border-indigo-800/70 text-slate-800 dark:text-indigo-100 font-medium"
              >
                <span className="text-indigo-500 dark:text-indigo-400 font-bold">•</span>
                <span>{item}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
