// The queue holds the files of the folder in which the user picked a song, so
// playback continues in that folder while the user browses another one.
export function createQueue(files, file) {
  return { files, currentId: file.id, playedIds: new Set([file.id]) };
}

// Moves the queue to the next file and returns it. Returns null at the end of
// the list or, in random order, when every file was already played.
export function advanceQueue(queue, isRandom) {
  let next;
  if (isRandom) {
    const unplayed = queue.files.filter((file) => !queue.playedIds.has(file.id));
    next = unplayed[Math.floor(Math.random() * unplayed.length)];
  } else {
    const index = queue.files.findIndex((file) => file.id === queue.currentId);
    next = queue.files[index + 1];
  }
  if (!next) {
    return null;
  }
  queue.currentId = next.id;
  queue.playedIds.add(next.id);
  return next;
}
