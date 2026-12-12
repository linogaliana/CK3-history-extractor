// Games known to the site, and the ones whose data was found at startup.

export const GAME_INFO = {
  ck3: { label: 'Crusader Kings III', short: 'CK3' },
  eu4: { label: 'Europa Universalis IV', short: 'EU4' },
};

// Keys of the games with data, in GAME_INFO order (ck3 first). Set once by main.js.
let available = [];

export function setAvailableGames(keys) {
  const wanted = new Set(keys);
  available = Object.keys(GAME_INFO).filter((key) => wanted.has(key));
}

export function hasGame(key) {
  return available.includes(key);
}

export function availableGames() {
  return [...available];
}
