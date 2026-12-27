import React from 'react';

const repository = 'https://github.com/xfuzzx/Dopamine-Tunes-Party';

export function ProjectLinks() {
  return (
    <nav aria-label="Project information" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-mono text-slate-400">
      {[
        ['GitHub', repository],
        ['Privacy', `${repository}/blob/main/PRIVACY.md`],
        ['Protocol', `${repository}/blob/main/PROTOCOL.md`],
      ].map(([label, url]) => (
        <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="hover:text-[#00ff66] underline underline-offset-4">
          {label}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ))}
    </nav>
  );
}
