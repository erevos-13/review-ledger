import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOTS,
  DEFAULT_BOT_PATTERN,
  createBotMatcher,
  normalizeLogin,
  parseBotList,
} from '../../src/core/bots.js';

describe('createBotMatcher (defaults)', () => {
  const isBot = createBotMatcher();

  it.each([...DEFAULT_BOTS])('treats default login %s as a bot', (login) => {
    expect(isBot(login)).toBe(true);
  });

  it.each(['github-actions[bot]', 'renovate[bot]', 'my-app[bot]', 'release-bot', 'Deploy-Bot', 'SOME-BOT'])(
    'matches the [bot] / -bot regex: %s',
    (login) => {
      expect(isBot(login)).toBe(true);
    },
  );

  it.each(['alice', 'robot', 'botanist', 'bot-maker', 'abbott', 'bot', 'cobot'])('does not flag human-looking %s', (login) => {
    expect(isBot(login)).toBe(false);
  });

  it('is case-insensitive for listed logins (GitHub logins are)', () => {
    expect(isBot('GitHub-Actions')).toBe(true);
    expect(isBot('CodeRabbitAI')).toBe(true);
  });

  it('strips the app/ prefix gh uses for GitHub App PR authors', () => {
    expect(isBot('app/dependabot')).toBe(true);
    expect(isBot('app/renovate')).toBe(true);
  });

  it('honours is_bot on actor objects', () => {
    expect(isBot({ login: 'app/some-new-app', is_bot: true })).toBe(true);
    expect(isBot({ login: 'alice', is_bot: false })).toBe(false);
  });

  it('never treats a missing login (ghost / deleted user) as a bot', () => {
    expect(isBot(undefined)).toBe(false);
    expect(isBot(null)).toBe(false);
    expect(isBot('')).toBe(false);
    expect(isBot({ login: null })).toBe(false);
  });
});

describe('createBotMatcher (configured)', () => {
  it('adds extra logins on top of the defaults', () => {
    const isBot = createBotMatcher({ bots: ['vercel', 'Linear'] });
    expect(isBot('vercel')).toBe(true);
    expect(isBot('linear')).toBe(true);
    expect(isBot('github-actions')).toBe(true);
    expect(isBot('alice')).toBe(false);
  });

  it('can drop the default list', () => {
    const isBot = createBotMatcher({ includeDefaultBots: false, bots: ['vercel'] });
    expect(isBot('github-actions')).toBe(false);
    expect(isBot('vercel')).toBe(true);
    expect(isBot('renovate[bot]')).toBe(true); // regex still applies
  });

  it('accepts a custom regex', () => {
    const isBot = createBotMatcher({ botPattern: /^svc-/i });
    expect(isBot('svc-deployer')).toBe(true);
    expect(isBot('release-bot')).toBe(false);
  });

  it('is stateless even when given a global regex', () => {
    const isBot = createBotMatcher({ botPattern: /-bot$/g });
    expect([isBot('a-bot'), isBot('a-bot'), isBot('a-bot')]).toEqual([true, true, true]);
  });

  it('ignores blank extra entries', () => {
    const isBot = createBotMatcher({ bots: ['', '  '] });
    expect(isBot('')).toBe(false);
  });

  it('exposes the default regex from the post', () => {
    expect(DEFAULT_BOT_PATTERN.source).toBe('\\[bot\\]$|-bot$');
    expect(DEFAULT_BOT_PATTERN.flags).toBe('i');
  });
});

describe('parseBotList / normalizeLogin', () => {
  it('splits comma lists like BOTS=a,b,c', () => {
    expect(parseBotList('a,b, c ,,')).toEqual(['a', 'b', 'c']);
    expect(parseBotList('')).toEqual([]);
    expect(parseBotList(undefined)).toEqual([]);
  });

  it('normalises logins', () => {
    expect(normalizeLogin(' App/Dependabot ')).toBe('dependabot');
    expect(normalizeLogin(null)).toBe('');
  });
});
