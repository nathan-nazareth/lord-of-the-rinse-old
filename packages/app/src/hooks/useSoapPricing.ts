import { useMemo } from 'react';
import type { CatalogAttribute, CatalogVariant } from '../types/catalog';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function useVariantPrice(
  selectedAttributes: Record<string, string | null>,
  variants: CatalogVariant[],
  catalogAttributes: Record<string, CatalogAttribute[]> = {},
) {
  return useMemo(() => {
    const selectedEntries = Object.entries(selectedAttributes).filter(([, v]) => v !== null);
    if (selectedEntries.length === 0) return { unitPrice: 0, matchedVariant: null };

    // Build a per-type index of (value -> set of attribute IDs). We use
    // both the attribute slug and the human-readable name because the
    // form stores the human-readable name as the selected value, while
    // the catalog may canonicalize on slug.
    const valueToAttrIdsByType: Record<string, Map<string, Set<string>>> = {};
    // Which attribute IDs actually appear on a sellable variant, per type.
    // A dimension nobody sells (colour is cosmetic in some catalogues)
    // must not stop a selection from matching a SKU.
    const soldAttrIdsByType = new Map<string, Set<string>>();
    const typeByAttrId = new Map<string, string>();
    for (const [type, attrs] of Object.entries(catalogAttributes)) {
      const byValue = new Map<string, Set<string>>();
      for (const attr of attrs) {
        typeByAttrId.set(attr.id, type);
        for (const v of [attr.slug, attr.name]) {
          let ids = byValue.get(v);
          if (!ids) {
            ids = new Set<string>();
            byValue.set(v, ids);
          }
          ids.add(attr.id);
        }
      }
      valueToAttrIdsByType[type] = byValue;
    }
    for (const variant of variants) {
      for (const attr of variant.attributes) {
        const type = typeByAttrId.get(attr.attributeId);
        if (!type) continue;
        let ids = soldAttrIdsByType.get(type);
        if (!ids) {
          ids = new Set<string>();
          soldAttrIdsByType.set(type, ids);
        }
        ids.add(attr.attributeId);
      }
    }

    // Resolve every selected dimension to the catalogue attribute ids it
    // can mean, and keep the dimensions that actually narrow the search.
    const dimensions = selectedEntries
      .filter((entry): entry is [string, string] => entry[1] !== null)
      .map(([type, selectedValue]) => {
        const soldAttrIds = soldAttrIdsByType.get(type);
        const byValue = valueToAttrIdsByType[type];
        // The catalogue names a size "75g" while the form works in grams
        // ("75"), so both spellings count as the same selection.
        const candidates = type === 'size' ? [selectedValue, `${selectedValue}g`] : [selectedValue];
        const candidateIds = candidates
          .map((candidate) => byValue?.get(candidate))
          .find((ids) => ids && ids.size > 0);
        // Only a dimension a sellable variant actually carries constrains
        // the match. A catalogue that sells colours as part of the SKU
        // filters on them; one where colour is cosmetic does not.
        const matchingAttrIds =
          candidateIds && soldAttrIds
            ? new Set([...candidateIds].filter((id) => soldAttrIds.has(id)))
            : new Set<string>();
        return { type, matchingAttrIds };
      })
      .filter((dimension) => dimension.matchingAttrIds.size > 0);

    // A selection that leaves nothing to narrow on cannot be mapped to a
    // product. Matching an arbitrary variant would price and ship a
    // different soap than the customer configured.
    if (dimensions.length === 0) {
      return { unitPrice: 0, matchedVariant: null };
    }

    const matched = variants.find((v) => {
      if (!v.enabled) return false;
      // The variant must carry at least one attribute value that maps
      // back, via the catalog, to each selected (type, value) pair.
      // We track consumed variant-attribute IDs so the same attribute
      // slot can't satisfy two different selected types.
      const consumed = new Set<string>();
      for (const { matchingAttrIds } of dimensions) {
        const attr = v.attributes.find(
          (a) => matchingAttrIds.has(a.attributeId) && !consumed.has(a.attributeId),
        );
        if (!attr) return false;
        consumed.add(attr.attributeId);
      }
      return true;
    });

    if (!matched) return { unitPrice: 0, matchedVariant: null };
    const unitPrice = Number.parseFloat(matched.unitPrice);
    return {
      unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
      matchedVariant: matched,
    };
  }, [selectedAttributes, variants, catalogAttributes]);
}
