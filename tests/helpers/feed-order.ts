import type { BrowserContext } from '@playwright/test';
import { feedOrderKey } from '../../lib/empty-room';
import { nameIds } from './name-ui-fixture';

// Each guest's feed is in their own order for the night, remembered in browser
// storage (lib/empty-room.ts, feedOrder). Specs about other behaviour (menus,
// likes, safety) are written for a known order: they store that order as the
// remembered one before the page loads, exactly as a guest's earlier visit
// would. tests/room/feed-shuffle.spec.ts covers the order itself.
export async function rememberFeedOrder(context: BrowserContext, profileIds: readonly string[], viewerId = nameIds.alice, nightId = nameIds.night) {
  await context.addInitScript(([key, value]) => {
    try { localStorage.setItem(key, value); } catch { /* Storage blocked: the spec itself blocks it. */ }
  }, [feedOrderKey(viewerId, nightId), JSON.stringify(profileIds)] as const);
}
