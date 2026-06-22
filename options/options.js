const skillsInput = document.getElementById('skills');
const autoSaveCheckbox = document.getElementById('autoSave');
const keepExportsCheckbox = document.getElementById('keepExportsAfterDownload');
const downloadSubfolderInput = document.getElementById('downloadSubfolder');
const subfolderSection = document.getElementById('subfolder-section');
const customFolderSection = document.getElementById('custom-folder-section');
const folderStatus = document.getElementById('folder-status');
const pickFolderBtn = document.getElementById('pick-folder-btn');
const clearFolderBtn = document.getElementById('clear-folder-btn');
const saveBtn = document.getElementById('save-btn');
const status = document.getElementById('status');
const modeRadios = document.querySelectorAll('input[name="downloadMode"]');

const DEFAULTS = {
  skills: '',
  autoSave: false,
  keepExportsAfterDownload: false,
  downloadMode: 'subfolder',
  downloadSubfolder: 'job-scraps',
};

function getSelectedMode() {
  return [...modeRadios].find((r) => r.checked)?.value || 'subfolder';
}

function updateModeSections() {
  const mode = getSelectedMode();
  subfolderSection.classList.toggle('hidden', mode !== 'subfolder');
  customFolderSection.classList.toggle('hidden', mode !== 'custom');
}

async function refreshFolderStatus() {
  const name = await getPickedDirectoryName();
  folderStatus.textContent = name
    ? `Wybrany folder: ${name}`
    : 'Nie wybrano folderu — kliknij „Wybierz folder”';
}

modeRadios.forEach((radio) => {
  radio.addEventListener('change', updateModeSections);
});

pickFolderBtn.addEventListener('click', async () => {
  try {
    const name = await pickExportDirectory();
    folderStatus.textContent = `Wybrany folder: ${name}`;
    status.textContent = 'Folder zapisany.';
    setTimeout(() => { status.textContent = ''; }, 2000);
  } catch (err) {
    status.textContent = '';
    folderStatus.textContent = `Błąd: ${err.message}`;
  }
});

clearFolderBtn.addEventListener('click', async () => {
  await clearPickedDirectory();
  await refreshFolderStatus();
});

chrome.storage.sync.get(DEFAULTS, (data) => {
  skillsInput.value = data.skills;
  autoSaveCheckbox.checked = data.autoSave;
  keepExportsCheckbox.checked = data.keepExportsAfterDownload;
  downloadSubfolderInput.value = data.downloadSubfolder;

  modeRadios.forEach((radio) => {
    radio.checked = radio.value === data.downloadMode;
  });

  updateModeSections();
  refreshFolderStatus();
});

saveBtn.addEventListener('click', () => {
  chrome.storage.sync.set(
    {
      skills: skillsInput.value.trim(),
      autoSave: autoSaveCheckbox.checked,
      keepExportsAfterDownload: keepExportsCheckbox.checked,
      downloadMode: getSelectedMode(),
      downloadSubfolder: downloadSubfolderInput.value.trim() || 'job-scraps',
    },
    () => {
      status.textContent = 'Zapisano.';
      setTimeout(() => { status.textContent = ''; }, 2000);
    }
  );
});
