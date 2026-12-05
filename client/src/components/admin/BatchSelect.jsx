import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';

/**
 * BatchSelect - "Import students into this batch." Students only enter a
 * batch the admin picks here (manual batches created in All Batches, plus
 * any batch ids already present in existing data). Falls back to a free
 * text field while the list is loading or if it fails, so existing import
 * flows can never be blocked.
 */
export default function BatchSelect({ value, onChange, className = '' }) {
  const [batches, setBatches] = useState(null);

  useEffect(() => {
    let alive = true;
    api.getAdminBatches()
      .then((d) => { if (alive) setBatches((d.batches || []).map((b) => b.batchId).sort()); })
      .catch(() => { if (alive) setBatches(null); });
    return () => { alive = false; };
  }, []);

  if (batches && batches.length > 0) {
    return (
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={className || 'w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono uppercase bg-white'}
      >
        <option value="">Import students into this batch...</option>
        {batches.map((b) => (
          <option key={b} value={b}>{b}</option>
        ))}
      </select>
    );
  }
  return (
    <input
      type="text"
      placeholder="e.g. BATCH-2026-Q4"
      value={value}
      onChange={(e) => onChange(e.target.value.toUpperCase())}
      className={className || 'w-full text-xs p-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono uppercase'}
    />
  );
}
