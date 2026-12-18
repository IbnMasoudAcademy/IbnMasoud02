import { supabase } from './supabase';
import { getCachedDiagram, setCachedDiagram } from './offlineCache';
import type { DiagramRow } from './types';

const memoryCache = new Map<string, DiagramRow>();

/**
 * Lazy-load a diagram SVG by key with memory + IndexedDB caching.
 * Never loads all 1,116 diagrams upfront.
 */
export async function loadDiagramByKey(key: string): Promise<DiagramRow | null> {
  if (!key) return null;
  const inMem = memoryCache.get(key);
  if (inMem) return inMem;

  const inIdb = await getCachedDiagram(key);
  if (inIdb) {
    memoryCache.set(key, inIdb);
    return inIdb;
  }

  const { data, error } = await supabase
    .from('diagrams')
    .select('key, width, height, svg_data')
    .eq('key', key)
    .maybeSingle();

  if (error || !data) return null;
  const row = data as DiagramRow;
  memoryCache.set(key, row);
  void setCachedDiagram(row);
  return row;
}
