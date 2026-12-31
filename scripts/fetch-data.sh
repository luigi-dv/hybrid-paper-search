#!/bin/bash
# Downloads the BEIR copies of SciFact and NFCorpus into data/ (git-ignored).
# The checksums pin the files that harness/FACTS.md describes.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data
BASE=https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets

fetch() {
    local name=$1 sha=$2
    if [ -f "data/$name/corpus.jsonl" ]; then echo "$name: already there"; return; fi
    curl -sSf -o "data/$name.zip" "$BASE/$name.zip"
    echo "$sha  data/$name.zip" | shasum -a 256 -c -
    unzip -q "data/$name.zip" -d data
    rm "data/$name.zip"
}

fetch scifact 536e14446a0ba56ed1398ab1055f39fe852686ecad24a6306c80c490fa8e0165
fetch nfcorpus efe5be03f8c5b86a5870102d0599d227c8c6e2484328e68c6522560385671b0b
