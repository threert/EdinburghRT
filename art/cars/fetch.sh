#!/bin/sh
# Pinned build inputs only. See notices/README.md for the model licence.
set -eu
source_url=https://raw.githubusercontent.com/jeantimex/showroom/01f8102d1adf60e7a439faffd8c977b3a3d07807
models="$1"
mkdir -p "$models"
curl -fL "$source_url/public/models/model-y.glb" -o "$models/model-y.glb"
curl -fL "$source_url/public/models/model-y.ao" -o "$models/model-y.ao"
curl -fL "$source_url/vehicles/tesla/model-y/panel-normals.js" -o "$models/panel-normals.mjs"
