import { createContext, useContext, useState } from "react";

const DRAFT_STORAGE_KEY = "spn_order_draft";

const OrderDraftContext = createContext(null);

function loadInitialDraft() {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : { pharmacy: null, items: [] };
  } catch {
    return { pharmacy: null, items: [] };
  }
}

export function OrderDraftProvider({ children }) {
  const [draft, setDraft] = useState(loadInitialDraft);

  const persist = (nextDraft) => {
    setDraft(nextDraft);
    try {
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(nextDraft));
    } catch {
      // Ignore storage quota errors gracefully
    }
  };

  /**
   * Select a medicine from a specific pharmacy.
   * Orders are strictly scoped to one pharmacy so Phase 2 pharmacy fulfillment stays clean.
   */
  const selectMedicineForOrder = (pharmacyInfo, medicineItem, quantity = 1, replaceDifferentPharmacy = false) => {
    const isDifferentPharmacy =
      draft.pharmacy && draft.pharmacy.pharmacy_id !== pharmacyInfo.pharmacy_id;

    if (isDifferentPharmacy && !replaceDifferentPharmacy && draft.items.length > 0) {
      return {
        conflict: true,
        currentPharmacyName: draft.pharmacy.pharmacy_name,
        newPharmacyName: pharmacyInfo.pharmacy_name,
      };
    }

    const baseItems = isDifferentPharmacy ? [] : [...draft.items];
    const existingIdx = baseItems.findIndex((i) => i.medicine_id === medicineItem.medicine_id);
    const maxQty = Math.max(1, Number(medicineItem.approximate_quantity || 1));

    if (existingIdx >= 0) {
      baseItems[existingIdx] = {
        ...baseItems[existingIdx],
        quantity: Math.min(maxQty, baseItems[existingIdx].quantity + quantity),
        max_quantity: maxQty,
      };
    } else {
      baseItems.push({
        medicine_id: medicineItem.medicine_id,
        name: medicineItem.name,
        brand: medicineItem.brand,
        strength: medicineItem.strength,
        form: medicineItem.form,
        requires_prescription: Boolean(medicineItem.requires_prescription),
        unit_price: Number(medicineItem.unit_price),
        max_quantity: maxQty,
        quantity: Math.min(maxQty, Math.max(1, quantity)),
      });
    }

    persist({
      pharmacy: {
        pharmacy_id: pharmacyInfo.pharmacy_id,
        pharmacy_name: pharmacyInfo.pharmacy_name,
        town: pharmacyInfo.town,
        address_line: pharmacyInfo.address_line,
        phone: pharmacyInfo.phone,
        delivery_fee: Number(pharmacyInfo.delivery_fee ?? 2.5),
        supports_delivery: pharmacyInfo.supports_delivery ?? true,
        supports_pickup: pharmacyInfo.supports_pickup ?? true,
      },
      items: baseItems,
    });

    return { conflict: false };
  };

  const updateItemQuantity = (medicineId, nextQuantity) => {
    const nextItems = draft.items
      .map((item) => {
        if (item.medicine_id !== medicineId) return item;
        const clamped = Math.max(1, Math.min(item.max_quantity || 99, Number(nextQuantity) || 1));
        return { ...item, quantity: clamped };
      });
    persist({ ...draft, items: nextItems });
  };

  const removeItem = (medicineId) => {
    const nextItems = draft.items.filter((item) => item.medicine_id !== medicineId);
    persist({
      pharmacy: nextItems.length > 0 ? draft.pharmacy : null,
      items: nextItems,
    });
  };

  const clearDraft = () => {
    persist({ pharmacy: null, items: [] });
  };

  const itemCount = draft.items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = draft.items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const requiresPrescription = draft.items.some((item) => item.requires_prescription);

  return (
    <OrderDraftContext.Provider
      value={{
        draft,
        itemCount,
        subtotal,
        requiresPrescription,
        selectMedicineForOrder,
        updateItemQuantity,
        removeItem,
        clearDraft,
      }}
    >
      {children}
    </OrderDraftContext.Provider>
  );
}

export function useOrderDraft() {
  const ctx = useContext(OrderDraftContext);
  if (!ctx) {
    throw new Error("useOrderDraft must be used inside OrderDraftProvider.");
  }
  return ctx;
}
