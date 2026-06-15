async function pickExportDirectory() {
  if (!window.showDirectoryPicker) {
    throw new Error('Twoja przeglądarka nie obsługuje wyboru folderu');
  }

  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  const perm = await handle.requestPermission({ mode: 'readwrite' });
  if (perm !== 'granted') {
    throw new Error('Brak uprawnień do zapisu w wybranym folderze');
  }

  await saveExportDirectoryHandle(handle);
  return handle.name;
}

async function clearPickedDirectory() {
  await clearExportDirectoryHandle();
}

async function getPickedDirectoryName() {
  const handle = await getExportDirectoryHandle();
  return handle ? handle.name : null;
}
