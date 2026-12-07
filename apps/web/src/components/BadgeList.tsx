import { Award } from 'lucide-react';
import { BADGES, earnedBadges, topBadges, type PlayerStats } from '@/lib/badges';

export function BadgeList({ stats, showLocked = false }: { stats: PlayerStats; showLocked?: boolean }) {
  const earned = new Set(earnedBadges(stats).map((badge) => badge.id));
  const shown = showLocked ? BADGES : topBadges(stats);
  if (shown.length === 0) return null;

  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Badges">
      {shown.map((badge) => {
        const has = earned.has(badge.id);
        return (
          <li
            key={badge.id}
            title={`${badge.name}: ${badge.description}${has ? '' : ' (locked)'}`}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
              has
                ? 'border-gold-light bg-forest text-gold-bright'
                : 'border-gold-border/50 bg-transparent text-[#8A7A66] opacity-70'
            }`}
          >
            <Award className="h-3 w-3" aria-hidden="true" />
            {badge.name}
            {!has && <span className="sr-only"> (locked)</span>}
          </li>
        );
      })}
    </ul>
  );
}
