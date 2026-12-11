/** Functions for the parsing and (inter-)conversion of {@link ItemBundle} lists. */

import { cloneDeep, clone } from "lodash-es";

import { isArray, entries, logger, keys } from "../common";

/**
 * Extract, validate and return all properties that intersect with {@link PROP_MAPPING}.
 * @param asset The relevant asset
 * @param properties The properties in question
 */
function sanitizeProperties(asset: Asset, properties?: ItemProperties): ItemProperties {
    if (properties === null || typeof properties !== "object") {
        return {};
    }

    const validPropKeys = new Set(ExtendedItemInitPropertyIgnore);
    if (!asset.EditOpacity) {
        validPropKeys.delete("Opacity");
    }
    if (asset.Archetype) {
        const item = AppearanceItem.fromAsset(asset, { property: properties });
        const options = ExtendedItemGatherOptions(item);
        for (const option of options) {
            if (option.OptionType === "VariableHeightOption") {
                validPropKeys.add("OverrideHeight");
            }
            for (const key of keys(option.ParentData.baselineProperty ?? {})) {
                if (!CraftingPropertyExclude.has(key)) {
                    validPropKeys.add(key);
                }
            }
        }
    }

    const ret: ItemProperties = {};
    for (const [key, value] of entries(properties)) {
        if (value === undefined || !validPropKeys.has(key)) {
            continue;
        }
        ret[key] = value as any;
    }
    return ret;
}

/** A map with various {@link Asset} validation checks for {@link fromItemBundles}. */
const UNSUPPORTED_ASSET_CHECKS = Object.freeze(new Map([
    ["Unknown asset", (asset: null | Asset) => asset == null],
    ["Unsupported owner-only asset", (asset: null | Asset) => asset?.OwnerOnly],
    ["Unsupported lovers-only asset", (asset: null | Asset) => asset?.LoverOnly],
    ["Unsupported D/S family-only asset", (asset: null | Asset) => asset?.FamilyOnly],
    ["Unsupported disabled asset", (asset: null | Asset) => !asset?.Enable],
    ["Unsupported script-asset", (asset: null | Asset) => asset?.Group?.Category === "Script"],
]));

/**
 * Convert an item bundle into a wheel of fortune item.
 * @param asset
 * @param item The original bundled item
 * @param custom
 * @returns The new wheel of fortune item
 */
export function fromItemBundle(
    asset: null | Asset,
    itemBundle: ItemBundle,
    custom: boolean = true,
): FWItem {
    for (const [msgPrefix, validationCheck] of UNSUPPORTED_ASSET_CHECKS) {
        if (validationCheck(asset)) {
            throw new Error(`${msgPrefix}: ${itemBundle.Group}${itemBundle}`);
        }
    }
    const item = ServerBundledItemToAppearanceItem("Female3DCG", itemBundle)!;
    return Object.freeze({
        Name: item.Asset.Name,
        Group: item.Asset.Group.Name,
        Custom: custom,
        Property: Object.freeze(sanitizeProperties(asset!, item.Property)),
        TypeRecord: Object.freeze(item.Property.TypeRecord),
        Color: Object.freeze(item.Color),
        Craft: Object.freeze(item.Craft),
        Equip: undefined,
    });
}

/**
 * Validate and convert a base64-deserialized {@link ItemBundle} or array thereof into a wheel of fortune item list.
 * @param items The original bundled item(s)
 * @returns The new list of wheel of fortune items
 */
export function fromItemBundles(items: ItemBundle | readonly ItemBundle[]): FWItem[] {
    if (!isArray(items)) {
        if (items !== null && typeof items === "object") {
            items = [items];
        } else {
            throw new TypeError(`Invalid "items" type: ${typeof items}`);
        }
    }

    // NOTE: Take extra care here as users can pass arbitrary arrays due to the handling of base64-decompressed data
    const ret: FWItem[] = [];
    const caughtErrors: Map<string, Error> = new Map();
    const groupsVisited: Set<AssetGroupName> = new Set();
    items.forEach((item, i)  => {
        let asset: null | Asset = null;
        try {
            asset = AssetGet("Female3DCG", item.Group, item.Name);
            const fwItem = fromItemBundle(asset, item);
            if (
                !groupsVisited.has(item.Group)
                && asset != null
                && (asset.Group.IsItem() || (asset.Group.IsAppearance() && asset.Group.AllowNone))
            ) {
                groupsVisited.add(item.Group);
                ret.push(fwItem);
            }
        } catch (ex) {
            let key = `${asset?.Group?.Name}${asset?.Name}`;
            if (key.includes("undefined")) {
                key = `Item ${i}`;
            }
            caughtErrors.set(key, <Error>ex);
        }
    });
    if (caughtErrors.size !== 0) {
        logger.log(`Failed to parse ${caughtErrors.size} of the provided items`, caughtErrors);
    }
    return ret;
}

/**
 * Convert a single wheel of fortune item into an item bundle
 * @param item The original wheel of fortune item
 * @param character
 */
export function toItemBundle(item: FWItem, character: Character): ItemBundle {
    const { Group, Name, Color, Craft, TypeRecord, Property } = item;
    const asset = AssetGet(character.AssetFamily, Group, Name);
    if (asset == null) {
        throw new Error(`Unknown asset: ${Group}${Name}`);
    }
    return ServerBundledItemFromAppearanceItem({
        ...item,
        Asset: asset,
        Difficulty: 0,
        Color: clone(Color ?? asset.DefaultColor) as BCColor[],
        Property: {
            ...cloneDeep(Property),
            TypeRecord: clone(TypeRecord),
        },
        Craft: cloneDeep(Craft),
    });
}

/**
 * Convert wheel of fortune items into an item bundle
 * @param items The original wheel of fortune items
 * @param character
 */
export function toItemBundles(items: readonly FWItem[], character: Character): ItemBundle[] {
    if (!isArray(items)) {
        throw new TypeError(`Invalid "items" type: ${typeof items}`);
    }
    return items.map(item => toItemBundle(item, character));
}
