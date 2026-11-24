import { afterAll } from 'bun:test';
import { removeTempDirs } from './helpers';

// Preloaded by bunfig.toml: runs once, after the last test of the run.
afterAll(removeTempDirs);
