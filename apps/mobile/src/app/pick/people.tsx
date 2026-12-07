import { useMemo, useState } from "react";
import { Field } from "@/kit/Field";
import { StyleSheet, Text } from "react-native";
import { Alert } from "@/kit/Dialog";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { createPerson, listPeople, save, type Person } from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { resolvePick } from "@/store/pick";
import { PickerHeader, PickerList, Tap } from "@/components/ui";
import { PersonAvatar } from "@/components/PersonAvatar";
import { C, S, themed, Fonts } from "@/constants/theme";
import { t } from "@/i18n";

export default function PickPeople() {
  const { key, selected, single, title, except } = useLocalSearchParams<{ key: string; selected?: string; single?: string; title?: string; except?: string }>();
  const one = single === "1";
  const initial = useMemo(() => new Set(selected ? selected.split(",").filter(Boolean) : []), [selected]);
  const [chosen, setChosen] = useState<string[]>(() => [...initial]);
  const [q, setQ] = useState("");
  const people = useQuery((db) => {
    const uses = new Map(db.all<{ person_id: string; n: number }>(
      `SELECT person_id, COUNT(*) AS n FROM transactions WHERE deleted=0 AND person_id IS NOT NULL GROUP BY person_id`).map((r) => [r.person_id, r.n]));
    return listPeople(db).filter((p) => p.id !== except).map((p) => ({ ...p, uses: uses.get(p.id) ?? 0 }))
      .sort((a, b) => Number(initial.has(b.id)) - Number(initial.has(a.id)) || b.uses - a.uses || a.sort - b.sort);
  }, [initial, except]);
  const name = q.trim();
  const filtered = name ? people.filter((p) => p.name.toLowerCase().includes(name.toLowerCase())) : people;
  const canCreate = !!name && !people.some((p) => p.name.toLowerCase() === name.toLowerCase());
  const finish = (ids: string[]) => { resolvePick(key, ids); router.back(); };
  const toggle = (id: string) => (one ? finish([id]) : setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])));
  const pickNew = (p: Person) => { if (one) { finish([p.id]); return; } setChosen((c) => (c.includes(p.id) ? c : [...c, p.id])); setQ(""); };
  const create = () => { if (canCreate) pickNew(mutate((db) => createPerson(db, { name }))); };

  const fromContacts = async () => {
    try {
      const { Contact } = await import("expo-contacts");
      const contact = await Contact.presentPicker();
      if (!contact) return;
      const full = (await contact.getFullName()).trim();
      if (!full) return;
      const known = people.find((p) => p.contact_id === contact.id) ?? people.find((p) => p.name.toLowerCase() === full.toLowerCase());
      if (known) {
        if (!known.contact_id) mutate((db) => save(db, "people", { ...known, contact_id: contact.id }));
        pickNew(known);
        return;
      }
      pickNew(mutate((db) => createPerson(db, { name: full, contact_id: contact.id })));
    } catch {
      Alert.alert(t("people.pick.contactsFailed"));
    }
  };

  const done = () => finish(canCreate ? (one ? [mutate((db) => createPerson(db, { name })).id] : [...chosen, mutate((db) => createPerson(db, { name })).id]) : chosen);

  return (
    <PickerList data={filtered} keyExtractor={(p) => p.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
      header={
        <PickerHeader title={title || t("people.pick.title")} done={one ? { onPress: canCreate ? done : () => router.back() } : { onPress: done, count: chosen.length + (canCreate ? 1 : 0) }}>
          <Field icon="person.badge.plus" wrapStyle={styles.search} value={q} onChangeText={setQ} placeholder={t("people.pick.search")} style={styles.input}
            autoCorrect={false} autoCapitalize="words" textContentType="name" onSubmitEditing={canCreate ? create : done} returnKeyType={canCreate ? "default" : "done"}
            accessibilityLabel={t("people.pick.searchA11y")} />
          {canCreate ? (
            <Tap onPress={create} style={styles.row} accessibilityRole="button" accessibilityLabel={t("people.pick.add", { name })}>
              <SymbolView name="plus.circle" size={22} tintColor={C.tint} />
              <Text style={[styles.name, { color: C.tint }]}>{t("people.pick.add", { name })}</Text>
            </Tap>
          ) : null}
          <Tap onPress={() => void fromContacts()} style={styles.row} accessibilityRole="button" accessibilityLabel={t("people.pick.contacts")}>
            <SymbolView name="person.crop.circle.badge.plus" size={22} tintColor={C.tint} />
            <Text style={[styles.name, { color: C.tint }]}>{t("people.pick.contacts")}</Text>
          </Tap>
        </PickerHeader>
      }
      renderItem={({ item: p }) => {
        const on = chosen.includes(p.id);
        return (
          <Tap onPress={() => toggle(p.id)} style={styles.row} accessibilityRole="button" accessibilityLabel={p.name} accessibilityState={{ selected: on }}>
            <PersonAvatar person={p} />
            <Text style={styles.name}>{p.name}</Text>
            {one ? (on ? <SymbolView name="checkmark" size={17} tintColor={C.tint} weight="semibold" /> : null) : <SymbolView name={on ? "checkmark.circle.fill" : "circle"} size={22} tintColor={on ? C.tint : C.tertiary} />}
          </Tap>
        );
      }}
      ListEmptyComponent={name ? null : <Text style={styles.empty}>{t("people.pick.empty")}</Text>}
    />
  );
}

const styles = themed(() => StyleSheet.create({
  search: { marginHorizontal: S.lg, marginTop: S.sm, marginBottom: S.xs },
  input: {},
  row: { flexDirection: "row", alignItems: "center", gap: S.md, paddingHorizontal: S.xl, minHeight: 52 },
  name: { fontFamily: Fonts.rounded, flex: 1, fontSize: 17, color: C.label },
  empty: { fontSize: 15, color: C.secondary, textAlign: "center", padding: S.xl },
}));
