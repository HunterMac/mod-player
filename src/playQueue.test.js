import { advanceQueue, createQueue } from './playQueue';

const files = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

const playAll = (queue, isRandom) => {
  const ids = [];
  let file;
  while ((file = advanceQueue(queue, isRandom))) {
    ids.push(file.id);
  }
  return ids;
};

test('plays the rest of the list in order, then stops', () => {
  expect(playAll(createQueue(files, files[1]), false)).toEqual(['c', 'd']);
});

test('random order plays every other file once, then stops', () => {
  expect(playAll(createQueue(files, files[1]), true).sort()).toEqual(['a', 'c', 'd']);
});

test('continues from the current file after a switch from random to list order', () => {
  const queue = createQueue(files, files[0]);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  expect(advanceQueue(queue, true).id).toBe('c');
  expect(advanceQueue(queue, false).id).toBe('d');
  vi.restoreAllMocks();
});
