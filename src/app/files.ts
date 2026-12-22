import type { Design } from '../model/design.ts';
import {
  toTerraform,
  TERRAFORM_TARGETS,
  type TerraformTarget,
} from '../model/terraform.ts';
import { parseTerraform } from '../model/terraformImport.ts';
import { parseBoard, toTemplate, type Template } from '../model/templates.ts';
import { exportData, importData } from '../ui/userStore.ts';
import { showToast } from './toast.ts';

/**
 * Boards in and out as files: JSON, Terraform and PNG exports, imports by
 * button or by dropping a file on the board, and your data as a whole.
 */
export interface FileActions {
  design: Design;
  /** The file name a board is exported under, without its extension. */
  boardName: () => string;
  png: () => Promise<Blob | null>;
  /** Puts an imported board on the board, as one undoable step, if it can. */
  showImportedBoard: (board: Template) => boolean;
  /** Before an import: the sidebar (on a phone) gets out of the way. */
  beforeImport: () => void;
}

const exportButton = document.querySelector<HTMLElement>('#export-board')!;
const terraformButton =
  document.querySelector<HTMLElement>('#export-terraform')!;
const terraformTarget =
  document.querySelector<HTMLSelectElement>('#terraform-target')!;
const exportPngButton = document.querySelector<HTMLElement>('#export-png')!;
const copyJsonButton = document.querySelector<HTMLElement>('#copy-json')!;
const importButton = document.querySelector<HTMLElement>('#import-board')!;
const importInput = document.querySelector<HTMLInputElement>('#import-file')!;
const dropZone = document.querySelector<HTMLElement>('#drop-zone')!;
const board = document.querySelector<HTMLElement>('.board')!;
const exportDataButton = document.querySelector<HTMLElement>('#export-data')!;
const importDataButton = document.querySelector<HTMLElement>('#import-data')!;
const importDataInput =
  document.querySelector<HTMLInputElement>('#import-data-file')!;

function download(file: Blob, fileName: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function setUpFiles(actions: FileActions): void {
  const { design } = actions;
  exportButton.addEventListener('click', () => {
    if (design.nodes.length === 0 && design.groups.length === 0) {
      showToast('The board is empty, so there is nothing to export yet.');
      return;
    }
    const json = JSON.stringify(toTemplate(design), null, 2);
    const fileName = `${actions.boardName()}.json`;
    download(new Blob([json], { type: 'application/json' }), fileName);
    showToast(`Exported “${fileName}”`);
  });

  for (const { id, name } of TERRAFORM_TARGETS) {
    terraformTarget.append(new Option(name, id));
  }

  terraformButton.addEventListener('click', () => {
    if (design.nodes.length === 0) {
      showToast('The board is empty, so there is nothing to export yet.');
      return;
    }
    const target = terraformTarget.value as TerraformTarget;
    const { text, warnings } = toTerraform(design, target);
    const fileName = `${actions.boardName()}-${target}.tf`;
    download(new Blob([text], { type: 'text/plain' }), fileName);
    const skipped =
      warnings.length === 0
        ? ''
        : `. ${warnings.length} without an equivalent, left as comments`;
    showToast(`Exported “${fileName}”${skipped}`);
  });

  exportPngButton.addEventListener('click', async () => {
    const png = await actions.png();
    if (!png) {
      showToast('The board is empty, so there is nothing to export yet.');
      return;
    }
    const fileName = `${actions.boardName()}.png`;
    download(png, fileName);
    showToast(`Exported “${fileName}”`);
  });

  importButton.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', () => {
    const files = [...(importInput.files ?? [])];
    // Cleared, so choosing the same file again still counts as a change.
    importInput.value = '';
    if (files.length > 0) importFile(files);
  });

  /** Checks a file before anything changes; a bad file never touches the board. */
  async function importFile(files: File[]): Promise<void> {
    actions.beforeImport();
    if (files.every((file) => /\.tf$/i.test(file.name))) {
      await importTerraform(files);
      return;
    }
    const [file] = files;
    const looksLikeJson =
      /\.json$/i.test(file.name) || file.type === 'application/json';
    if (files.length > 1 || !looksLikeJson) {
      showToast(
        files.length > 1
          ? 'Drop one .json board file, or only .tf files.'
          : `“${file.name}” isn't a .json or .tf file, so it can't be imported.`,
        { error: true },
      );
      return;
    }
    const result = parseBoard(await file.text(), file.name);
    if ('error' in result) {
      showToast(`Couldn't import “${file.name}”: ${result.error}`, {
        error: true,
      });
      return;
    }
    if (!actions.showImportedBoard(result.board)) return;
    showToast(`Imported “${file.name}”`, { undo: true });
  }

  /** Several .tf files are read as one set of resources. */
  async function importTerraform(files: File[]): Promise<void> {
    const text = (await Promise.all(files.map((file) => file.text()))).join(
      '\n',
    );
    const result = parseTerraform(text);
    if ('error' in result) {
      showToast(`Couldn't import Terraform: ${result.error}`, { error: true });
      return;
    }
    if (!actions.showImportedBoard(result.board)) return;
    const unknown = result.notes.length;
    showToast(
      unknown === 0
        ? 'Imported Terraform'
        : `Imported Terraform. ${unknown} resource${unknown === 1 ? ' has' : 's have'} no equivalent and ${unknown === 1 ? 'shows' : 'show'} as External Service`,
      { undo: true },
    );
  }

  // Files dragged over the board light up a drop target, so dropping feels
  // safe. Counting enters and leaves keeps it lit across the board's parts.
  let fileDragDepth = 0;
  const carriesFiles = (event: DragEvent) =>
    event.dataTransfer?.types.includes('Files') ?? false;

  function setDropZoneShown(shown: boolean): void {
    if (!shown) fileDragDepth = 0;
    dropZone.hidden = !shown;
  }

  board.addEventListener('dragenter', (event) => {
    if (!carriesFiles(event)) return;
    fileDragDepth += 1;
    setDropZoneShown(true);
  });
  board.addEventListener('dragleave', (event) => {
    if (!carriesFiles(event)) return;
    fileDragDepth -= 1;
    if (fileDragDepth <= 0) setDropZoneShown(false);
  });
  board.addEventListener('dragover', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'copy';
  });
  board.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setDropZoneShown(false);
    importFile([...event.dataTransfer!.files]);
  });

  // Dropped anywhere else, the browser would open the file and leave the app.
  window.addEventListener('dragover', (event) => {
    if (carriesFiles(event)) event.preventDefault();
  });
  window.addEventListener('drop', (event) => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    setDropZoneShown(false);
    showToast('Drop the file onto the board to import it.');
  });

  copyJsonButton.addEventListener('click', async () => {
    const json = JSON.stringify(toTemplate(design), null, 2);
    await navigator.clipboard.writeText(json);
    copyJsonButton.textContent = 'Copied!';
    setTimeout(() => (copyJsonButton.textContent = 'Copy board as JSON'), 1500);
  });

  exportDataButton.addEventListener('click', () => {
    const fileName = `system-design-data-${new Date().toISOString().slice(0, 10)}.json`;
    download(new Blob([exportData()], { type: 'application/json' }), fileName);
    showToast(`Exported “${fileName}”`);
  });
  importDataButton.addEventListener('click', () => importDataInput.click());
  importDataInput.addEventListener('change', async () => {
    const [file] = importDataInput.files ?? [];
    importDataInput.value = '';
    if (!file) return;
    const merged = importData(await file.text());
    showToast(
      merged === null
        ? `"${file.name}" isn't an export of your data.`
        : `Imported ${merged} ${merged === 1 ? 'change' : 'changes'} from "${file.name}".`,
      { error: merged === null },
    );
  });
}
