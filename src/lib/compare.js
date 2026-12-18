import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'marketlocal.compare.v1';
const CHANGE_EVENT = 'marketlocal:compare-changed';
const MAX_ITEMS = 4;

function readCompare() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function writeCompare(ids) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(0, MAX_ITEMS)));
  } catch (error) {
    /* stockage local indisponible */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function useCompare() {
  const [compare, setCompare] = useState(readCompare);

  useEffect(() => {
    const sync = () => setCompare(readCompare());
    window.addEventListener(CHANGE_EVENT, sync);
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, []);

  const toggleCompare = useCallback((productId) => {
    const current = readCompare();
    if (current.includes(productId)) {
      writeCompare(current.filter((id) => id !== productId));
    } else if (current.length < MAX_ITEMS) {
      writeCompare([...current, productId]);
    }
  }, []);

  const removeCompare = useCallback((productId) => {
    writeCompare(readCompare().filter((id) => id !== productId));
  }, []);

  const clearCompare = useCallback(() => writeCompare([]), []);

  return {
    compare,
    count: compare.length,
    isFull: compare.length >= MAX_ITEMS,
    toggleCompare,
    removeCompare,
    clearCompare,
    isCompared: (productId) => compare.includes(productId),
  };
}
