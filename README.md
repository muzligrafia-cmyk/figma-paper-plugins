# figma-paper-plugins

Two small private Figma plugins for the **Paper types** component: a paper swatch component whose variants are named `Paper=<name>, Category=<brand>`.

| Folder | What it does |
|---|---|
| `paper-variant-importer/` | Builds paper variants in bulk from a CSV list and a set of swatch images. |
| `paper-finder/` | Lets you type part of a paper name and switch the selected instances to the matching paper. |
| `data/paper_types.csv` | The paper list (file name, paper name, brand). |

The swatch images are **not** in this repo, because they belong to the company. Keep them somewhere separate.

---

## Installing (once per plugin, in the Figma desktop app)

1. Download or clone this repo.
2. In Figma, open **Menu → Plugins → Development → Import plugin from manifest…**
3. Pick the `manifest.json` inside the plugin's folder.
4. To update a plugin later, replace the files in its folder. You don't need to import it again.

---

## Paper Variant Importer

**Before you start:** save a named version with **File → Save to version history**, so you have a clear point to go back to.

1. Click the **Paper types** component (or one of its variants) on the canvas.
2. Run **Plugins → Development → Paper Variant Importer**.
3. **Pick the CSV.** It works with comma, semicolon and tab-separated files, and with both UTF-8 and older Hungarian Excel exports. It guesses which columns are which:
   - **Image file column:** the image file names, for example `Crush Kiwi.jpg`. The extension can be left off.
   - **Paper name column:** the text that goes in the text box.
   - **Category column (optional):** the brand. Without it, new variants get `Category=Uncategorized`.
4. **Pick the images.** Press Ctrl+A in the file window to select a whole folder. The file window only shows one folder at a time, so copy all the images into one folder first.
5. Check the summary, which lists any rows without a matching image. Then click **Create N variants**.

**Replace existing papers**
- **Off:** papers that are already in the set are skipped, and only new ones are added.
- **On:** papers that are already in the set get the new image, name text and category.

Matching works by paper name, and capital letters don't count. If the CSV lists the same name twice, the first row wins.

Details:
- Images fill the 110×110 square and get cropped to it. PNG, JPG and GIF are used as they are, and other formats are converted to PNG.
- The plugin finds the image square by its layer name (`Image`, `img`, `kép`, `swatch`…) or by its size, and uses the first text layer for the name.
- Variant names can't contain commas, so `Sirio, Black` is shown as `Sirio - Black` in the variant list. The text box keeps the real name.

## Paper Finder

1. Select one or more Paper types instances, or a frame that contains them.
2. Run **Plugins → Development → Paper Finder** and type part of a name.
3. Click a result or press **Enter** to switch every selected instance. Use **↑ ↓** to move through the list and **Esc** to close.

- **If nothing is selected:** picking a paper drops a new instance in the middle of the screen.
- **What the search finds:** parts of any word (`kiw` finds Crush Kiwi and Keaykolour Kiwi), several bits in any order (`keay blue`), and names with different spacing or accents (`color style` finds Colorstyle). It also suggests the closest name when there's a typo (`lavendar` finds Lavender).
- **Narrowing it down:** the brand drop-down limits the list to one brand.
- **Where it looks:** it finds the component through a selected instance, or on the current page.

## Updating the paper list

Add new rows to `data/paper_types.csv` (`File,Name,Category`), put the new images in your image folder, and run the importer again. Papers you already have are skipped.
