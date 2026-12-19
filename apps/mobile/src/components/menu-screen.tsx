import { useEffect, useRef, useState } from "react";
import { FlatList, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { Plus, Search, X } from "lucide-react-native";
import type { SaleGroupKind } from "@gaurav-pos/shared";

import type { HubBootstrap } from "../lib/hub-client";
import { formatMobileMenuActionLabel } from "../lib/menu-actions";
import { amountInputToPaise, formatRupees, isValidAmountInput } from "../lib/mobile-format";
import { useAppStyles, useInputColors, usePalette } from "../styles/app-styles";
import { EmptyState } from "./app-shell";
import { Button, Field } from "./ui-primitives";
import { FormModal } from "./form-modal";
import { Pressable } from "./pressable";

function MenuScreen({
  selectedTableName,
  visibleMenu,
  saleGroupFilters,
  selectedSaleGroup,
  hasSearch,
  hasNewItems,
  draftQuantitiesByMenuItemId,
  draftSelectionLabelsByMenuItemId,
  searchValue,
  virtualized,
  saleGroups,
  productionUnits,
  onSearchChange,
  onSaleGroupChange,
  onAddItem,
  onAddOpenItem,
}: {
  selectedTableName: string | null;
  visibleMenu: HubBootstrap["menuItems"];
  saleGroupFilters: Array<[SaleGroupKind, string]>;
  selectedSaleGroup: SaleGroupKind | null;
  hasSearch: boolean;
  draftTotal: number;
  hasNewItems: boolean;
  draftQuantitiesByMenuItemId: Record<string, number>;
  draftSelectionLabelsByMenuItemId: Record<string, string>;
  searchValue: string;
  virtualized: boolean;
  saleGroups: NonNullable<HubBootstrap["saleGroups"]>;
  productionUnits: HubBootstrap["productionUnits"];
  onSearchChange: (value: string) => void;
  onSaleGroupChange: (value: SaleGroupKind | null) => void;
  onAddItem: (menuItemId: string, variantId?: string) => void;
  onAddOpenItem: (input: { openName: string; openPricePaise: number; saleGroupId: string; productionUnitId?: string | null }) => boolean;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const inputColors = useInputColors();
  const { width, fontScale } = useWindowDimensions();
  const availableWidth = Math.min(width, 960) / Math.max(fontScale, 1);
  const columns = availableWidth >= 930 ? 3 : availableWidth >= 630 ? 2 : 1;
  const menuList = useRef<FlatList<HubBootstrap["menuItems"][number]>>(null);
  useEffect(() => {
    menuList.current?.scrollToOffset({ offset: 0, animated: false });
  }, [searchValue, selectedSaleGroup]);
  const activeSaleGroups = saleGroups.filter((group) => group.active !== false && group.active !== 0);
  const activeProductionUnits = productionUnits.filter((unit) => unit.active !== false && unit.active !== 0);
  const defaultSaleGroupId = activeSaleGroups.find((group) => group.id === "sg-food")?.id ?? activeSaleGroups[0]?.id ?? "sg-food";
  const [openItemVisible, setOpenItemVisible] = useState(false);
  const [openItemName, setOpenItemName] = useState("");
  const [openItemPrice, setOpenItemPrice] = useState("");
  const [openItemGroupId, setOpenItemGroupId] = useState(defaultSaleGroupId);
  const [openItemUnit, setOpenItemUnit] = useState("default");
  const [openItemError, setOpenItemError] = useState<string | null>(null);
  const priceRef = useRef<TextInput>(null);
  const [submitted, setSubmitted] = useState(false);
  const priceValid = isValidAmountInput(openItemPrice) && amountInputToPaise(openItemPrice) > 0;
  useEffect(() => {
    setOpenItemVisible(false);
    setOpenItemName("");
    setOpenItemPrice("");
  }, [selectedTableName]);
  const activeLabel = selectedSaleGroup ? (saleGroupFilters.find(([kind]) => kind === selectedSaleGroup)?.[1] ?? "Best matches") : "All";
  const empty = !selectedTableName ? (
    <EmptyState title="No table selected" text="Choose a table to add dishes." />
  ) : hasSearch || selectedSaleGroup ? (
    <View style={styles.menuEmpty}>
      <EmptyState title="No dishes found" text="Try another name or group." compact />
      <Pressable
        style={styles.secondaryButton}
        onPress={() => {
          onSearchChange("");
          onSaleGroupChange(null);
        }}
      >
        <Text style={styles.secondaryButtonText}>Show all dishes</Text>
      </Pressable>
    </View>
  ) : (
    <EmptyState title="No dishes yet" text="Add menu items on the hub." />
  );
  const header = (
    <>
      <View style={styles.menuSearchRow}>
        <View style={styles.menuSearch}>
          <Search size={18} strokeWidth={1.7} color={palette.muted} />
          <TextInput
            accessibilityLabel="Search dishes"
            style={styles.menuSearchInput}
            value={searchValue}
            onChangeText={onSearchChange}
            autoCorrect={false}
            returnKeyType="search"
            placeholder="Search dishes"
            {...inputColors}
          />
          {searchValue ? (
            <Pressable accessibilityLabel="Clear dish search" style={styles.searchClear} onPress={() => onSearchChange("")}>
              <X size={17} color={palette.muted} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityLabel="Add open item"
          style={[styles.openItemButton, !selectedTableName && styles.buttonDisabled]}
          disabled={!selectedTableName}
          onPress={() => {
            setOpenItemGroupId(defaultSaleGroupId);
            setOpenItemUnit("default");
            setOpenItemError(null);
            setSubmitted(false);
            setOpenItemVisible(true);
          }}
        >
          <Plus size={18} color={palette.inverseText} />
          {availableWidth >= 340 ? <Text style={styles.openItemLabel}>Open item</Text> : null}
        </Pressable>
      </View>
      {saleGroupFilters.length > 1 || selectedSaleGroup ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          contentContainerStyle={styles.filterChips}
        >
          <Pressable
            accessibilityState={{ selected: selectedSaleGroup === null }}
            style={[styles.filterChip, selectedSaleGroup === null && styles.filterChipActive]}
            onPress={() => onSaleGroupChange(null)}
          >
            <Text style={[styles.filterChipText, selectedSaleGroup === null && styles.filterChipTextActive]}>All</Text>
          </Pressable>
          {saleGroupFilters.map(([kind, label]) => (
            <Pressable
              key={kind}
              accessibilityState={{ selected: selectedSaleGroup === kind }}
              style={[styles.filterChip, selectedSaleGroup === kind && styles.filterChipActive]}
              onPress={() => onSaleGroupChange(kind)}
            >
              <Text style={[styles.filterChipText, selectedSaleGroup === kind && styles.filterChipTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </>
  );
  const closeOpenItem = () => {
    setOpenItemVisible(false);
    setOpenItemError(null);
  };
  const submitOpenItem = () => {
    const openPricePaise = amountInputToPaise(openItemPrice);
    setSubmitted(true);
    setOpenItemError(null);
    if (!openItemName.trim() || !priceValid) return;
    const added = onAddOpenItem({
      openName: openItemName.trim(),
      openPricePaise,
      saleGroupId: openItemGroupId,
      ...(openItemUnit === "default" ? {} : { productionUnitId: openItemUnit === "none" ? null : openItemUnit }),
    });
    if (!added) return setOpenItemError("Couldn’t add the item. Check the selected table and group.");
    setOpenItemName("");
    setOpenItemPrice("");
    closeOpenItem();
  };
  const openItemModal = (
    <FormModal visible={openItemVisible} transparent animationType="fade" onRequestClose={closeOpenItem}>
      <View style={styles.popupBackdrop}>
        <View style={styles.popupCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.flexText}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Open item</Text>
              <Text style={styles.muted}>Table {selectedTableName}</Text>
            </View>
            <Button label="Close" tone="secondary" onPress={closeOpenItem} />
          </View>
          <ScrollView
            style={styles.popupScroll}
            contentContainerStyle={styles.formStack}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <Field
              label="Item name"
              accessibilityLabel="Open item name"
              value={openItemName}
              onChangeText={setOpenItemName}
              placeholder="e.g. Special thali"
              autoCapitalize="words"
              maxLength={160}
              returnKeyType="next"
              onSubmitEditing={() => priceRef.current?.focus()}
              error={submitted && !openItemName.trim() ? "Enter an item name." : undefined}
            />
            <Field
              ref={priceRef}
              label="Price (₹)"
              accessibilityLabel="Open item price"
              value={openItemPrice}
              onChangeText={setOpenItemPrice}
              placeholder="0.00"
              keyboardType="decimal-pad"
              returnKeyType="done"
              error={submitted && !priceValid ? "Enter a price above zero with up to two decimal places." : undefined}
            />
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Group</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filterChips}>
                {activeSaleGroups.map((group) => (
                  <Pressable
                    key={group.id}
                    accessibilityState={{ selected: openItemGroupId === group.id }}
                    style={[styles.filterChip, openItemGroupId === group.id && styles.filterChipActive]}
                    onPress={() => setOpenItemGroupId(group.id)}
                  >
                    <Text style={[styles.filterChipText, openItemGroupId === group.id && styles.filterChipTextActive]}>{group.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Send to</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filterChips}>
                <Pressable
                  accessibilityState={{ selected: openItemUnit === "default" }}
                  style={[styles.filterChip, openItemUnit === "default" && styles.filterChipActive]}
                  onPress={() => setOpenItemUnit("default")}
                >
                  <Text style={[styles.filterChipText, openItemUnit === "default" && styles.filterChipTextActive]}>Group default</Text>
                </Pressable>
                <Pressable
                  accessibilityState={{ selected: openItemUnit === "none" }}
                  style={[styles.filterChip, openItemUnit === "none" && styles.filterChipActive]}
                  onPress={() => setOpenItemUnit("none")}
                >
                  <Text style={[styles.filterChipText, openItemUnit === "none" && styles.filterChipTextActive]}>No KOT</Text>
                </Pressable>
                {activeProductionUnits.map((unit) => (
                  <Pressable
                    key={unit.id}
                    accessibilityState={{ selected: openItemUnit === unit.id }}
                    style={[styles.filterChip, openItemUnit === unit.id && styles.filterChipActive]}
                    onPress={() => setOpenItemUnit(unit.id)}
                  >
                    <Text style={[styles.filterChipText, openItemUnit === unit.id && styles.filterChipTextActive]}>{unit.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
            {openItemError ? <Text style={styles.dangerText} accessibilityLiveRegion="polite">{openItemError}</Text> : null}
            <Button label={priceValid ? `Add open item · ₹${formatRupees(amountInputToPaise(openItemPrice))}` : "Add open item"} accessibilityLabel="Confirm open item" onPress={submitOpenItem} />
          </ScrollView>
        </View>
      </View>
    </FormModal>
  );

  if (virtualized) {
    return (
      <>
        <View style={[styles.panel, styles.menuPanel, styles.virtualMenuPanel]}>
          <View style={styles.menuToolbar}>{header}</View>
          <FlatList
            ref={menuList}
            key={`menu-${columns}`}
            data={selectedTableName ? visibleMenu : []}
            numColumns={columns}
            columnWrapperStyle={columns > 1 ? styles.menuGridRow : undefined}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => (
              <View style={columns > 1 ? [styles.menuGridTile, { maxWidth: columns === 3 ? "32.4%" : "49.2%" }] : undefined}>
                <MenuItemRow
                  menuItem={item}
                  fillTile={columns > 1}
                  draftQuantity={draftQuantitiesByMenuItemId[item.id] ?? 0}
                  draftSelectionLabel={draftSelectionLabelsByMenuItemId[item.id]}
                  onAddItem={onAddItem}
                />
              </View>
            )}
            ListEmptyComponent={empty}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={[styles.virtualMenuList, hasNewItems && styles.screenContentWithDraft]}
          />
        </View>
        {openItemModal}
      </>
    );
  }

  return (
    <>
      <View style={[styles.panel, styles.menuPanel]}>
        {header}
        {!selectedTableName || !visibleMenu.length ? (
          empty
        ) : (
          <MenuListSection
            title={`${hasSearch ? "Best matches" : activeLabel} · ${visibleMenu.length} item${visibleMenu.length === 1 ? "" : "s"}`}
            items={visibleMenu}
            draftQuantitiesByMenuItemId={draftQuantitiesByMenuItemId}
            draftSelectionLabelsByMenuItemId={draftSelectionLabelsByMenuItemId}
            onAddItem={onAddItem}
          />
        )}
      </View>
      {openItemModal}
    </>
  );
}

function MenuListSection({
  title,
  items,
  draftQuantitiesByMenuItemId,
  draftSelectionLabelsByMenuItemId,
  onAddItem,
}: {
  title: string;
  items: HubBootstrap["menuItems"];
  draftQuantitiesByMenuItemId: Record<string, number>;
  draftSelectionLabelsByMenuItemId: Record<string, string>;
  onAddItem: (menuItemId: string, variantId?: string) => void;
}) {
  const styles = useAppStyles();
  if (!items.length) return null;
  return (
    <View style={styles.menuSection}>
      <Text style={styles.subhead}>{title}</Text>
      <View style={styles.menuList}>
        {items.map((menuItem) => (
          <MenuItemRow
            key={menuItem.id}
            menuItem={menuItem}
            draftQuantity={draftQuantitiesByMenuItemId[menuItem.id] ?? 0}
            draftSelectionLabel={draftSelectionLabelsByMenuItemId[menuItem.id]}
            onAddItem={onAddItem}
          />
        ))}
      </View>
    </View>
  );
}

function MenuItemRow({
  menuItem,
  draftQuantity = 0,
  fillTile = false,
  draftSelectionLabel,
  onAddItem,
}: {
  menuItem: HubBootstrap["menuItems"][number];
  draftQuantity?: number;
  fillTile?: boolean;
  draftSelectionLabel?: string;
  onAddItem: (menuItemId: string, variantId?: string) => void;
}) {
  const styles = useAppStyles();
  const palette = usePalette();
  const variants = menuItem.variants?.filter((variant) => Boolean(variant.active)) ?? [];
  const activeVariants =
    variants.length || menuItem.sale_group_kind === "alcohol"
      ? variants
      : [{ id: "", label: "Regular", kind: "default", price_paise: menuItem.price_paise }];
  const singleVariant = activeVariants.length === 1 ? activeVariants[0] : null;
  const itemStyle = [styles.menuItem, fillTile && styles.menuFillTile, draftQuantity > 0 && styles.menuItemSelected];
  const identity = (
    <View style={[styles.menuIdentity, !singleVariant && styles.menuIdentityFull]}>
      {draftQuantity > 0 ? (
        <Text accessibilityLabel={`${draftQuantity} selected`} style={styles.menuSelectedQuantity}>
          {draftQuantity}×
        </Text>
      ) : null}
      <View style={styles.menuText}>
        <Text style={styles.menuName}>{menuItem.name}</Text>
        {singleVariant && singleVariant.kind !== "default" ? <Text style={styles.muted}>{singleVariant.label}</Text> : null}
      </View>
    </View>
  );
  if (singleVariant) {
    const actionLabel = formatMobileMenuActionLabel({
      kind: singleVariant.kind,
      label: singleVariant.label,
      pricePaise: singleVariant.price_paise,
    });
    return (
      <Pressable
        accessibilityLabel={`Add ${menuItem.name}, ${actionLabel}`}
        style={[itemStyle, styles.menuItemInline]}
        onPress={() => onAddItem(menuItem.id, singleVariant.id || undefined)}
      >
        {identity}
        <View style={styles.menuRowPrice}>
          <Text style={styles.menuRowPriceText}>₹{formatRupees(singleVariant.price_paise)}</Text>
          <View style={styles.menuRowPlus} importantForAccessibility="no">
            <Plus size={18} color={palette.tealInk} />
          </View>
        </View>
      </Pressable>
    );
  }
  return (
    <View style={itemStyle}>
      {identity}
      {!activeVariants.length ? (
        <Text style={styles.muted}>Unavailable</Text>
      ) : (
        <View style={styles.variantWrap}>
          {activeVariants.map((variant) => (
            <Pressable
              key={variant.id}
              accessibilityLabel={`Add ${menuItem.name}, ${variant.label}, ₹${formatRupees(variant.price_paise)}`}
              style={styles.variantChip}
              onPress={() => onAddItem(menuItem.id, variant.id)}
            >
              <Text style={styles.filterChipText}>{variant.label}</Text>
              <Text style={styles.variantPrice}>₹{formatRupees(variant.price_paise)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {draftSelectionLabel ? <Text style={styles.draftSelectionText}>Added {draftSelectionLabel}</Text> : null}
    </View>
  );
}

export { MenuItemRow, MenuScreen };
