from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json
import shutil

root = Path(__file__).resolve().parent
name = json.loads((root / "plugin.json").read_text())["name"]
version = json.loads((root / "package.json").read_text())["version"]
(root / "dist").mkdir(exist_ok=True)
shutil.copyfile(root / "src/index.js", root / "dist/index.js")
archive = root / f"decky-guides-{version}.zip"
with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
    for path in ["package.json", "plugin.json", "dist/index.js"]:
        bundle.write(root / path, f"{name}/{path}")
print(archive)
