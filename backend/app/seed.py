"""Idempotent demo data seeder for MEDVOX.

Seeds strictly synthetic sample records:
- 5 sample local-town pharmacies (with Phase 2 owner_user_id prepared)
- 20 sample medicines (OTC, Prescription-required, Cold-chain tagged)
- Separately identifiable per-pharmacy inventory entries
- 2 sample customer accounts (+ 1 dormant pharmacy_owner user for Phase 2 DB parity)
- Sample saved delivery addresses, orders across tracking stages, and medicine requests

All demo records are marked is_demo_data=True where applicable and use synthetic contact info.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Customer,
    DeliveryAddress,
    Medicine,
    MedicineRequest,
    Order,
    OrderItem,
    OrderStatusHistory,
    Pharmacy,
    PharmacyInventory,
    User,
)
from app.security import hash_password
from app.utils import TOWN_REFERENCE_COORDS, compute_availability_status

logger = logging.getLogger(__name__)

LEGACY_DEMO_PHARMACY_LOCATIONS = {
    "Maplewood Care Pharmacy": (
        "Chennai Care Pharmacy", "Chennai", "T. Nagar", "12 North Usman Road, T. Nagar",
        "600017", "+91-90000-0101", "care.chennai@example.com",
    ),
    "GreenLeaf Community Pharmacy": (
        "GreenLeaf Community Pharmacy", "Coimbatore", "Gandhipuram",
        "42 Cross Cut Road, Gandhipuram", "641012", "+91-90000-0102",
        "hello.greenleaf@example.com",
    ),
    "Riverbend Health Apothecary": (
        "Riverbend Health Apothecary", "Madurai", "Anna Nagar", "18 80 Feet Road, Anna Nagar",
        "625020", "+91-90000-0103", "desk.riverbend@example.com",
    ),
    "Lakeside Family Pharmacy": (
        "Tiruchirappalli Family Pharmacy", "Tiruchirappalli", "Cantonment",
        "28 Williams Road, Cantonment", "620001", "+91-90000-0104",
        "support.trichy@example.com",
    ),
    "Sunrise Wellness Chemists": (
        "Sunrise Wellness Chemists", "Salem", "Fairlands", "7 Cherry Road, Fairlands",
        "636016", "+91-90000-0105", "team.sunrise@example.com",
    ),
}

DEMO_CUSTOMER_CITIES = {
    "asha.demo@example.com": ("Chennai", "600017"),
    "ravi.demo@example.com": ("Tiruchirappalli", "620001"),
}


def migrate_legacy_demo_locations(db: Session) -> None:
    """Move the original synthetic U.S. demo locations to Tamil Nadu city centers."""
    pharmacies = db.execute(select(Pharmacy).where(Pharmacy.is_demo_data.is_(True))).scalars()
    migrated = False
    for pharmacy in pharmacies:
        location = LEGACY_DEMO_PHARMACY_LOCATIONS.get(pharmacy.name)
        if not location:
            continue
        name, town, locality, address_line, postal_code, phone, email = location
        pharmacy.name = name
        pharmacy.town = town
        pharmacy.locality = locality
        pharmacy.address_line = address_line
        pharmacy.postal_code = postal_code
        pharmacy.phone = phone
        pharmacy.email = email
        pharmacy.latitude, pharmacy.longitude = TOWN_REFERENCE_COORDS[town]
        migrated = True

    if not migrated:
        return

    customers = db.execute(
        select(Customer)
        .join(User)
        .where(User.email.in_(DEMO_CUSTOMER_CITIES))
    ).scalars()
    legacy_names = (
        ("Maplewood Care Pharmacy", "Chennai Care Pharmacy"),
        ("Lakeside Family Pharmacy", "Tiruchirappalli Family Pharmacy"),
        ("Maplewood", "Chennai"),
        ("Lakeside", "Tiruchirappalli"),
    )
    for customer in customers:
        town, postal_code = DEMO_CUSTOMER_CITIES[customer.user.email]
        customer.preferred_town = town
        for address in customer.delivery_addresses:
            if address.town in ("Maplewood", "Lakeside"):
                address.town = town
                address.postal_code = postal_code
                if address.landmark:
                    for old_name, new_name in legacy_names:
                        address.landmark = address.landmark.replace(old_name, new_name)
        for request in customer.medicine_requests:
            if request.town in ("Maplewood", "Lakeside"):
                request.town = town
        for order in customer.orders:
            if order.delivery_address_snapshot:
                for old_name, new_name in legacy_names:
                    order.delivery_address_snapshot = order.delivery_address_snapshot.replace(
                        old_name, new_name
                    )
            for history in order.status_history:
                if history.note:
                    for old_name, new_name in legacy_names:
                        history.note = history.note.replace(old_name, new_name)

    db.commit()
    logger.info("Migrated legacy demo pharmacy locations to Tamil Nadu cities.")


def ensure_portal_demo_accounts(db: Session) -> None:
    """Ensure demo admin user exists alongside seeded pharmacy_owner account."""
    existing_admin = db.execute(
        select(User).where(User.email == "admin.demo@example.com")
    ).scalar_one_or_none()
    if existing_admin is None:
        db.add(
            User(
                email="admin.demo@example.com",
                password_hash=hash_password("DemoUser123!"),
                role="admin",
                is_active=True,
            )
        )
        db.commit()


def seed_demo_data(db: Session) -> None:
    """Populate realistic sample demo data once when the database is empty."""
    existing_pharmacy = db.execute(select(Pharmacy.id).limit(1)).scalar_one_or_none()
    if existing_pharmacy is not None:
        migrate_legacy_demo_locations(db)
        ensure_portal_demo_accounts(db)
        return

    logger.info("Seeding MEDVOX sample demo data...")
    now = datetime.now(timezone.utc)

    # 1. Sample Customer Accounts & Phase-2 Owner / Admin Accounts (strictly synthetic)
    demo_pw = hash_password("DemoUser123!")

    asha_user = User(email="asha.demo@example.com", password_hash=demo_pw, role="customer")
    ravi_user = User(email="ravi.demo@example.com", password_hash=demo_pw, role="customer")
    owner_user = User(email="owner.demo@example.com", password_hash=demo_pw, role="pharmacy_owner")
    admin_user = User(email="admin.demo@example.com", password_hash=demo_pw, role="admin")
    db.add_all([asha_user, ravi_user, owner_user, admin_user])
    db.flush()

    asha_customer = Customer(
        user_id=asha_user.id,
        full_name="Asha Verma",
        phone="+1-555-0141",
        preferred_town="Chennai",
    )
    ravi_customer = Customer(
        user_id=ravi_user.id,
        full_name="Ravi Nair",
        phone="+1-555-0142",
        preferred_town="Tiruchirappalli",
    )
    db.add_all([asha_customer, ravi_customer])
    db.flush()

    # 2. 5 Sample Pharmacies
    pharmacies_data = [
        {
            "owner_user_id": owner_user.id,
            "name": "Chennai Care Pharmacy",
            "license_number": "DEMO-PH-1001",
            "town": "Chennai",
            "locality": "T. Nagar",
            "address_line": "12 North Usman Road, T. Nagar",
            "postal_code": "600017",
            "phone": "+91-90000-0101",
            "email": "care.chennai@example.com",
            "opening_hours": "Daily 8:00 AM - 10:00 PM",
            "latitude": 13.0827,
            "longitude": 80.2707,
            "supports_delivery": True,
            "supports_pickup": True,
            "delivery_fee": Decimal("2.00"),
            "is_featured": True,
        },
        {
            "owner_user_id": None,
            "name": "GreenLeaf Community Pharmacy",
            "license_number": "DEMO-PH-1002",
            "town": "Coimbatore",
            "locality": "Gandhipuram",
            "address_line": "42 Cross Cut Road, Gandhipuram",
            "postal_code": "641012",
            "phone": "+91-90000-0102",
            "email": "hello.greenleaf@example.com",
            "opening_hours": "Mon-Sat 8:30 AM - 9:00 PM",
            "latitude": 11.0168,
            "longitude": 76.9558,
            "supports_delivery": True,
            "supports_pickup": True,
            "delivery_fee": Decimal("2.50"),
            "is_featured": True,
        },
        {
            "owner_user_id": None,
            "name": "Riverbend Health Apothecary",
            "license_number": "DEMO-PH-1003",
            "town": "Madurai",
            "locality": "Anna Nagar",
            "address_line": "18 80 Feet Road, Anna Nagar",
            "postal_code": "625020",
            "phone": "+91-90000-0103",
            "email": "desk.riverbend@example.com",
            "opening_hours": "Daily 7:30 AM - 9:30 PM",
            "latitude": 9.9252,
            "longitude": 78.1198,
            "supports_delivery": True,
            "supports_pickup": True,
            "delivery_fee": Decimal("2.00"),
            "is_featured": True,
        },
        {
            "owner_user_id": None,
            "name": "Tiruchirappalli Family Pharmacy",
            "license_number": "DEMO-PH-1004",
            "town": "Tiruchirappalli",
            "locality": "Cantonment",
            "address_line": "28 Williams Road, Cantonment",
            "postal_code": "620001",
            "phone": "+91-90000-0104",
            "email": "support.trichy@example.com",
            "opening_hours": "Daily 9:00 AM - 9:00 PM",
            "latitude": 10.7905,
            "longitude": 78.7047,
            "supports_delivery": True,
            "supports_pickup": True,
            "delivery_fee": Decimal("3.00"),
            "is_featured": False,
        },
        {
            "owner_user_id": None,
            "name": "Sunrise Wellness Chemists",
            "license_number": "DEMO-PH-1005",
            "town": "Salem",
            "locality": "Fairlands",
            "address_line": "7 Cherry Road, Fairlands",
            "postal_code": "636016",
            "phone": "+91-90000-0105",
            "email": "team.sunrise@example.com",
            "opening_hours": "Mon-Sun 8:00 AM - 8:30 PM",
            "latitude": 11.6643,
            "longitude": 78.1460,
            "supports_delivery": True,
            "supports_pickup": True,
            "delivery_fee": Decimal("2.50"),
            "is_featured": False,
        },
    ]

    pharmacies: list[Pharmacy] = []
    for item in pharmacies_data:
        pharmacy = Pharmacy(**item, is_active=True, is_demo_data=True)
        db.add(pharmacy)
        pharmacies.append(pharmacy)
    db.flush()

    # 3. 20 Sample Medicines
    medicines_data = [
        # 1
        ("Paracetamol (Acetaminophen)", "Acetaminophen", "Calpol Relief", "500 mg", "Tablet", "Pain & Fever", "16 Tablets", "Over-the-counter analgesic and fever reducer for everyday aches and mild fever.", False, False, None, None),
        # 2
        ("Ibuprofen", "Ibuprofen", "AdvilCare", "400 mg", "Tablet", "Pain & Fever", "12 Tablets", "Anti-inflammatory pain relief tablet for muscle pain, headache, and fever.", False, False, None, None),
        # 3
        ("Amoxicillin", "Amoxicillin", "Amoxil", "500 mg", "Capsule", "Antibiotics", "15 Capsules", "Broad-spectrum penicillin antibiotic. Requires valid prescription and pharmacist check.", True, False, None, None),
        # 4
        ("Azithromycin", "Azithromycin", "ZithroMed", "250 mg", "Tablet", "Antibiotics", "6 Tablets", "Macrolide antibiotic course. Dispensed strictly after pharmacist prescription verification.", True, False, None, None),
        # 5
        ("Cetirizine", "Cetirizine Hydrochloride", "Zyrtec Clear", "10 mg", "Tablet", "Allergy", "10 Tablets", "Once-daily antihistamine for seasonal allergies, sneezing, and watery eyes.", False, False, None, None),
        # 6
        ("Loratadine", "Loratadine", "Claritin Day", "10 mg", "Tablet", "Allergy", "14 Tablets", "Non-drowsy antihistamine tablet for hay fever and mild allergic symptoms.", False, False, None, None),
        # 7
        ("Metformin", "Metformin Hydrochloride", "Glucophage XR", "500 mg", "Tablet", "Diabetes Care", "30 Tablets", "Extended-release blood glucose management tablet. Requires prescription verification.", True, False, None, None),
        # 8
        ("Insulin Glargine", "Insulin Glargine", "Lantus SoloStar", "100 IU/mL", "Injection Pen", "Diabetes Care", "1 Prefilled Pen (3 mL)", "Long-acting basal insulin pen. Cold-chain item stored at 2°C-8°C; requires prescription.", True, True, 2.0, 8.0),
        # 9
        ("Salbutamol Inhaler", "Albuterol Sulfate", "Ventolin HFA", "100 mcg/dose", "Inhaler", "Respiratory", "200 Metered Doses", "Quick-relief bronchodilator metered-dose inhaler. Prescription verification required.", True, False, None, None),
        # 10
        ("Budesonide Nasal Spray", "Budesonide", "Rhinocort Aqua", "64 mcg/spray", "Nasal Spray", "Respiratory", "120 Sprays", "Gentle nasal spray for allergic rhinitis congestion relief.", False, False, None, None),
        # 11
        ("Omeprazole", "Omeprazole", "Prilosec Gastro", "20 mg", "Capsule", "Digestive", "14 Capsules", "Delayed-release acid reducer for frequent heartburn management.", False, False, None, None),
        # 12
        ("Oral Rehydration Salts", "Glucose-Electrolyte Mix", "Electral Plus", "21.8 g", "Powder Sachet", "Digestive", "5 Sachets", "Balanced electrolyte hydration sachets for fluid replenishment.", False, False, None, None),
        # 13
        ("Atorvastatin", "Atorvastatin Calcium", "Lipitor Care", "20 mg", "Tablet", "Cardiovascular", "30 Tablets", "Cholesterol-lowering statin therapy. Pharmacist verification of prescription required.", True, False, None, None),
        # 14
        ("Amlodipine", "Amlodipine Besylate", "Norvasc", "5 mg", "Tablet", "Cardiovascular", "30 Tablets", "Calcium channel blocker for blood pressure control. Requires prescription verification.", True, False, None, None),
        # 15
        ("Dextromethorphan Syrup", "Dextromethorphan HBr", "Robitussin Dry", "15 mg/5 mL", "Syrup", "Cold & Cough", "120 mL Bottle", "Non-prescription cough suppressant syrup for dry cough relief.", False, False, None, None),
        # 16 (Deliberately unavailable across all sample pharmacies so Request Medicine is testable)
        ("Guaifenesin Chest Expectorant", "Guaifenesin", "Mucinex Liquid", "100 mg/5 mL", "Syrup", "Cold & Cough", "120 mL Bottle", "Expectorant syrup to thin mucus. Currently unavailable across sample town stock.", False, False, None, None),
        # 17
        ("Mupirocin Topical Ointment", "Mupirocin", "Bactroban Topical", "2% w/w", "Ointment", "First Aid", "15 g Tube", "Topical antibacterial ointment for localized skin infections. Requires prescription.", True, False, None, None),
        # 18
        ("Povidone-Iodine Antiseptic", "Povidone-Iodine", "Betadine Care", "10% w/v", "Solution", "First Aid", "100 mL Bottle", "Broad-spectrum antiseptic wound cleanser for minor cuts and scrapes.", False, False, None, None),
        # 19
        ("Carboxymethylcellulose Eye Drops", "CMC Sodium", "Refresh Tears", "0.5% w/v", "Eye Drops", "Eye Care", "15 mL Bottle", "Lubricating artificial tear drops for temporary relief of dry eyes.", False, False, None, None),
        # 20 (Deliberately unavailable across all sample pharmacies for Rx unavailability testing)
        ("Oseltamivir", "Oseltamivir Phosphate", "Tamiflu", "75 mg", "Capsule", "Antiviral", "10 Capsules", "Prescription antiviral therapy. Currently out of stock in sample town pharmacies.", True, False, None, None),
    ]

    medicines: list[Medicine] = []
    for (
        name,
        generic_name,
        brand,
        strength,
        form,
        category,
        pack_size,
        description,
        requires_rx,
        requires_cold,
        t_min,
        t_max,
    ) in medicines_data:
        med = Medicine(
            name=name,
            generic_name=generic_name,
            brand=brand,
            strength=strength,
            form=form,
            category=category,
            pack_size=pack_size,
            description=description,
            requires_prescription=requires_rx,
            requires_cold_chain=requires_cold,
            storage_temp_min_c=t_min,
            storage_temp_max_c=t_max,
            is_demo_data=True,
        )
        db.add(med)
        medicines.append(med)
    db.flush()

    # 4. Separately Identifiable Pharmacy Inventory Matrix (pharmacy_idx, med_idx, qty, price)
    # Medicines index 15 (Guaifenesin) and 19 (Oseltamivir) have 0 stock across town to test Medicine Not Available -> Request
    inventory_matrix = [
        # Pharmacy 0: Chennai Care Pharmacy (Broad inventory)
        (0, 0, 52, "4.50"),
        (0, 1, 38, "5.75"),
        (0, 2, 24, "12.50"),
        (0, 3, 8, "15.00"),   # Low Stock
        (0, 4, 41, "6.25"),
        (0, 6, 30, "14.00"),
        (0, 7, 6, "48.00"),   # Cold-chain Low Stock
        (0, 8, 19, "24.50"),
        (0, 10, 28, "9.90"),
        (0, 11, 60, "5.20"),
        (0, 12, 22, "18.50"),
        (0, 14, 15, "7.80"),
        (0, 17, 34, "6.50"),
        (0, 18, 25, "11.20"),
        # Pharmacy 1: GreenLeaf Community Pharmacy
        (1, 0, 29, "4.75"),
        (1, 2, 16, "13.00"),
        (1, 4, 18, "6.00"),
        (1, 5, 33, "8.40"),
        (1, 6, 14, "13.75"),
        (1, 9, 12, "14.50"),
        (1, 10, 9, "10.20"),  # Low Stock
        (1, 11, 45, "5.00"),
        (1, 13, 21, "11.80"),
        (1, 16, 7, "16.25"),  # Low Stock
        (1, 17, 19, "6.75"),
        # Pharmacy 2: Riverbend Health Apothecary
        (2, 0, 64, "4.40"),
        (2, 1, 22, "5.50"),
        (2, 3, 18, "14.75"),
        (2, 5, 20, "8.10"),
        (2, 7, 11, "47.50"),  # Cold-chain Available
        (2, 8, 6, "25.00"),   # Low Stock
        (2, 12, 15, "18.00"),
        (2, 13, 27, "11.50"),
        (2, 14, 31, "7.60"),
        (2, 18, 12, "10.90"),
        # Pharmacy 3: Tiruchirappalli Family Pharmacy
        (3, 0, 40, "4.60"),
        (3, 1, 18, "5.90"),
        (3, 2, 9, "12.80"),   # Low Stock
        (3, 4, 25, "6.40"),
        (3, 6, 26, "14.25"),
        (3, 9, 17, "14.20"),
        (3, 11, 35, "5.30"),
        (3, 13, 14, "12.00"),
        (3, 16, 14, "16.00"),
        (3, 17, 22, "6.60"),
        # Pharmacy 4: Sunrise Wellness Chemists
        (4, 0, 15, "4.85"),
        (4, 4, 7, "6.50"),    # Low Stock
        (4, 5, 24, "8.25"),
        (4, 8, 14, "24.00"),
        (4, 10, 21, "9.75"),
        (4, 12, 8, "18.75"),  # Low Stock
        (4, 14, 18, "7.95"),
        (4, 18, 16, "11.00"),
        # Explicit 0-stock sample entries for unavailable medicines at Chennai Care
        (0, 15, 0, "8.90"),
        (0, 19, 0, "34.00"),
    ]

    inventory_lookup: dict[tuple[int, int], PharmacyInventory] = {}
    for p_idx, m_idx, qty, price_str in inventory_matrix:
        med = medicines[m_idx]
        inv = PharmacyInventory(
            pharmacy_id=pharmacies[p_idx].id,
            medicine_id=med.id,
            approximate_quantity=qty,
            availability_status=compute_availability_status(qty),
            unit_price=Decimal(price_str),
            reorder_threshold=10,
            storage_zone="Cold Chain Unit (2-8C)" if med.requires_cold_chain else "Ambient Shelf A",
            is_demo_data=True,
            last_updated_at=now,
        )
        db.add(inv)
        inventory_lookup[(p_idx, m_idx)] = inv
    db.flush()

    # 5. Saved Delivery Addresses
    asha_home = DeliveryAddress(
        customer_id=asha_customer.id,
        label="Home",
        recipient_name="Asha Verma",
        phone="+1-555-0141",
        street_address="45 Cedar Lane, Apt 3B",
        town="Chennai",
        landmark="Near T. Nagar Bus Terminus",
        postal_code="600017",
        is_default=True,
    )
    asha_parents = DeliveryAddress(
        customer_id=asha_customer.id,
        label="Parents' Residence",
        recipient_name="Mohan Verma",
        phone="+1-555-0149",
        street_address="19 Pondy Bazaar Road",
        town="Chennai",
        landmark="Near Pondy Bazaar",
        postal_code="600017",
        is_default=False,
    )
    ravi_home = DeliveryAddress(
        customer_id=ravi_customer.id,
        label="Home",
        recipient_name="Ravi Nair",
        phone="+1-555-0142",
        street_address="214 Williams Road",
        town="Tiruchirappalli",
        landmark="Near Rockfort",
        postal_code="620001",
        is_default=True,
    )
    db.add_all([asha_home, asha_parents, ravi_home])
    db.flush()

    # 6. Sample Orders across the 6 tracking stages
    def _create_sample_order(
        *,
        order_number: str,
        customer: Customer,
        pharmacy_idx: int,
        fulfillment_type: str,
        address: DeliveryAddress | None,
        status_chain: list[tuple[str, str, int]],
        line_specs: list[tuple[int, int]],
        prescription_reference: str | None = None,
    ) -> None:
        pharmacy = pharmacies[pharmacy_idx]
        subtotal = Decimal("0.00")
        has_rx = False
        items_to_add: list[OrderItem] = []

        for med_idx, qty in line_specs:
            med = medicines[med_idx]
            inv = inventory_lookup[(pharmacy_idx, med_idx)]
            line_total = (inv.unit_price * qty).quantize(Decimal("0.01"))
            subtotal += line_total
            if med.requires_prescription:
                has_rx = True
            items_to_add.append(
                OrderItem(
                    medicine_id=med.id,
                    inventory_id=inv.id,
                    medicine_name_snapshot=med.name,
                    brand_snapshot=med.brand,
                    strength_snapshot=med.strength,
                    form_snapshot=med.form,
                    requires_prescription=med.requires_prescription,
                    quantity=qty,
                    unit_price=inv.unit_price,
                    line_total=line_total,
                )
            )

        delivery_fee = pharmacy.delivery_fee if fulfillment_type == "home_delivery" else Decimal("0.00")
        total = (subtotal + delivery_fee).quantize(Decimal("0.01"))
        addr_snapshot = None
        if address and fulfillment_type == "home_delivery":
            addr_snapshot = (
                f"{address.recipient_name} ({address.phone}) — "
                f"{address.street_address}, {address.town} {address.postal_code}"
            )

        final_status = status_chain[-1][0]
        created_at = now - timedelta(hours=status_chain[0][2])
        updated_at = now - timedelta(hours=status_chain[-1][2])

        order = Order(
            order_number=order_number,
            customer_id=customer.id,
            pharmacy_id=pharmacy.id,
            delivery_address_id=address.id if address and fulfillment_type == "home_delivery" else None,
            fulfillment_type=fulfillment_type,
            delivery_address_snapshot=addr_snapshot,
            status=final_status,
            requires_pharmacist_verification=has_rx,
            prescription_acknowledged=has_rx,
            prescription_reference=prescription_reference,
            customer_notes="Sample demonstration order",
            subtotal_amount=subtotal,
            delivery_fee=delivery_fee,
            total_amount=total,
            is_demo_data=True,
            created_at=created_at,
            updated_at=updated_at,
        )
        db.add(order)
        db.flush()

        for item in items_to_add:
            item.order_id = order.id
            db.add(item)

        for step_status, step_note, hours_ago in status_chain:
            db.add(
                OrderStatusHistory(
                    order_id=order.id,
                    status=step_status,
                    note=step_note,
                    actor_role="customer" if step_status == "Order Placed" else "pharmacy_staff",
                    created_at=now - timedelta(hours=hours_ago),
                )
            )

    _create_sample_order(
        order_number="ORD-DEMO-1001",
        customer=asha_customer,
        pharmacy_idx=0,
        fulfillment_type="home_delivery",
        address=asha_home,
        status_chain=[
            ("Order Placed", "Order received by Chennai Care Pharmacy.", 4),
            ("Pharmacy Verification", "OTC items reviewed against order details.", 3),
            ("Accepted", "Pharmacy confirmed sample item availability.", 2),
            ("Preparing", "Order packed and sealed for local courier dispatch.", 1),
            ("Out for Delivery", "Local rider is en route to Cedar Lane.", 0),
        ],
        line_specs=[(0, 2), (4, 1), (11, 1)],
    )

    _create_sample_order(
        order_number="ORD-DEMO-1002",
        customer=asha_customer,
        pharmacy_idx=1,
        fulfillment_type="self_pickup",
        address=None,
        status_chain=[
            ("Order Placed", "Self-pickup order placed with GreenLeaf Community Pharmacy.", 2),
            (
                "Pharmacy Verification",
                "Awaiting licensed pharmacist prescription verification under local regulations.",
                1,
            ),
        ],
        line_specs=[(6, 1)],
        prescription_reference="DEMO-RX-4092",
    )

    _create_sample_order(
        order_number="ORD-DEMO-1003",
        customer=asha_customer,
        pharmacy_idx=2,
        fulfillment_type="home_delivery",
        address=asha_parents,
        status_chain=[
            ("Order Placed", "Order submitted to Riverbend Health Apothecary.", 72),
            ("Pharmacy Verification", "Order verified by duty pharmacist.", 71),
            ("Accepted", "Accepted for scheduled town delivery.", 70),
            ("Preparing", "Packaged with care instructions.", 69),
            ("Out for Delivery", "Dispatched via Chennai local courier.", 68),
            ("Delivered", "Delivered to recipient at Willow Court.", 67),
        ],
        line_specs=[(1, 1), (18, 1)],
    )

    _create_sample_order(
        order_number="ORD-DEMO-1004",
        customer=ravi_customer,
        pharmacy_idx=3,
        fulfillment_type="home_delivery",
        address=ravi_home,
        status_chain=[
            ("Order Placed", "Order submitted to Tiruchirappalli Family Pharmacy.", 5),
            ("Pharmacy Verification", "Verified by pharmacist.", 4),
            ("Accepted", "Accepted by Tiruchirappalli Family Pharmacy.", 3),
            ("Preparing", "Preparing medicine package.", 1),
        ],
        line_specs=[(0, 1), (9, 1)],
    )

    # 7. Sample Medicine Requests
    db.add_all(
        [
            MedicineRequest(
                request_code="REQ-DEMO-1001",
                customer_id=asha_customer.id,
                preferred_pharmacy_id=pharmacies[0].id,
                medicine_name="Oseltamivir",
                brand="Tamiflu",
                strength="75 mg",
                form="Capsule",
                quantity_requested=10,
                town="Chennai",
                notes="Sample unavailable-medicine request awaiting pharmacy sourcing update.",
                status="Sourcing",
                created_at=now - timedelta(days=1),
                updated_at=now - timedelta(hours=6),
            ),
            MedicineRequest(
                request_code="REQ-DEMO-1002",
                customer_id=ravi_customer.id,
                preferred_pharmacy_id=pharmacies[3].id,
                medicine_name="Guaifenesin Chest Expectorant",
                brand="Mucinex Liquid",
                strength="100 mg/5 mL",
                form="Syrup",
                quantity_requested=1,
                town="Tiruchirappalli",
                notes="Need 120 mL bottle when restocked.",
                status="Submitted",
                created_at=now - timedelta(hours=10),
                updated_at=now - timedelta(hours=10),
            ),
        ]
    )

    db.commit()
    logger.info("Sample demo data seeded successfully (5 pharmacies, 20 medicines, sample orders).")
