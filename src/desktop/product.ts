// What Stripbay is called where a rename breaks things once a version is out: the app macOS knows by its identifier,
// its notifications and its permissions with it. The feed of its updates and the repo its versions come from belong
// here too. Each is written here only.

export const PRODUCT_NAME = 'Stripbay';
export const BUNDLE_IDENTIFIER = 'com.aurelienribon.stripbay';

// The public repo of Stripbay. Versions come out on its GitHub Releases, each with the feed Sparkle reads
// (appcast.xml): the latest release always serves the latest feed.
export const REPO = 'AurelienRibon/stripbay';
export const REPO_URL = `https://github.com/${REPO}`;
export const RELEASES_URL = `${REPO_URL}/releases`;
export const FEED_URL = `${RELEASES_URL}/latest/download/appcast.xml`;
// The public half of the EdDSA key the versions are signed with, its private half in the owner's keychain, under
// this account of Sparkle's generate_keys.
export const UPDATES_PUBLIC_KEY = '8lxn9WGMwPEjtOE+6sphZU960dZhnAlsHvplVi5MCGU=';
export const UPDATES_KEY_ACCOUNT = 'stripbay';
