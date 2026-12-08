export const TEST_IDS = {
  cardTile: 'card-tile',
  lanternTrailBoard: 'lantern-trail-board',
  boardTokenThinking: 'board-token-thinking',
  botThinkingBadge: 'bot-thinking-badge',
  mobileActionBar: 'mobile-action-bar',
  shareResultsBtn: 'share-results-btn',
  storySoFarRecap: 'story-so-far-recap',
  wakingRealm: 'waking-realm',
  watchingBadge: 'watching-badge',
  watcherCount: 'watcher-count',
  takeSeatBtn: 'take-seat-btn',
  watchInsteadBtn: 'watch-instead-btn',
  recapRound: (roundNumber: number) => `recap-round-${roundNumber}` as const,
} as const;

export const DATA_ATTRS = {
  cardId: 'data-card-id',
  boardSpace: 'data-board-space',
  boardToken: 'data-board-token',
} as const;
