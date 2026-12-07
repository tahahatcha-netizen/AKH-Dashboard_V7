const FILTER_STATE_KEY = "akh-dashboard-visual-state";

export class ViewerVisualStateController {
  constructor({ viewer, filteringExtension, selectionExtension }) {
    this.viewer = viewer;
    this.filteringExtension = filteringExtension;
    this.selectionExtension = selectionExtension;
    this.lastSignature = "";
    this.defaultSelectionOptions = selectionExtension?.options;
  }

  apply({
    allObjectIds,
    activeObjectIds,
    colorGroups,
    colorsByObjectId,
    selectedObjectIds = [],
    ghostMode = "ghost"
  }) {
    const allIds = [...new Set(allObjectIds)].sort();
    const activeIds = new Set(activeObjectIds);
    const ghostIds = allIds.filter((id) => !activeIds.has(id));
    const selectionIds = [...new Set(selectedObjectIds)]
      .filter((id) => activeIds.has(id))
      .sort();
    const signature = JSON.stringify([
      ghostMode,
      colorGroups,
      ghostIds,
      selectionIds
    ]);
    if (signature === this.lastSignature) return false;

    this.selectionExtension?.clearSelection();
    this.filteringExtension.resetFilters();
    if (colorGroups.length) {
      this.filteringExtension.setUserObjectColors(colorGroups);
    }
    if (ghostIds.length) {
      this.filteringExtension.hideObjects(
        ghostIds,
        FILTER_STATE_KEY,
        false,
        ghostMode === "ghost"
      );
    }

    if (selectionIds.length && this.selectionExtension) {
      const selectedColor = colorsByObjectId.get(selectionIds[0]);
      const options = this.selectionExtension.options;
      if (selectedColor && /^#[\da-f]{6}$/i.test(selectedColor)) {
        this.selectionExtension.options = {
          ...options,
          selectionMaterialData: {
            ...options.selectionMaterialData,
            color: Number.parseInt(selectedColor.slice(1), 16)
          }
        };
      }
      this.selectionExtension.selectObjects(selectionIds);
    } else if (this.defaultSelectionOptions && this.selectionExtension) {
      this.selectionExtension.options = this.defaultSelectionOptions;
    }

    this.viewer.requestRender();
    this.lastSignature = signature;
    return true;
  }

  reset() {
    this.selectionExtension?.clearSelection();
    this.filteringExtension.resetFilters();
    if (this.defaultSelectionOptions && this.selectionExtension) {
      this.selectionExtension.options = this.defaultSelectionOptions;
    }
    this.lastSignature = "";
    this.viewer.requestRender();
  }
}
