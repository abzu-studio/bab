// The tests use two made-up client identities (tests/fixtures/identities), like a server would read them.
import { readdirSync, readFileSync } from 'node:fs';
import { setIdentities } from '../src/core/identities';

const dir = new URL('./fixtures/identities/', import.meta.url);
setIdentities(readdirSync(dir).map(d => JSON.parse(readFileSync(new URL(`${d}/identity.json`, dir), 'utf8'))));
