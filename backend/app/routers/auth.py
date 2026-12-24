"""Customer registration, login, logout, and profile management routes."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Customer, User
from app.schemas import (
    AuthTokenResponse,
    CustomerProfileOut,
    LoginRequest,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    ProfileUpdateRequest,
    RegisterRequest,
)
from app.security import (
    create_access_token,
    get_current_customer,
    get_current_user,
    hash_password,
    verify_password,
)
from app.security import create_password_reset_token, decode_password_reset_token
from app.services.email import send_email
from app.config import get_settings

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def _to_profile_out(user: User, customer: Customer) -> CustomerProfileOut:
    return CustomerProfileOut(
        id=customer.id,
        user_id=user.id,
        email=user.email,
        role=user.role,
        full_name=customer.full_name,
        phone=customer.phone,
        preferred_town=customer.preferred_town,
        created_at=customer.created_at,
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
def register_customer(payload: RegisterRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    """Register a new customer account (role is always enforced server-side as 'customer')."""
    normalized_email = payload.email.strip().lower()
    existing = db.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in instead.",
        )

    user = User(
        email=normalized_email,
        password_hash=hash_password(payload.password),
        role="customer",
        is_active=True,
    )
    db.add(user)
    db.flush()

    customer = Customer(
        user_id=user.id,
        full_name=payload.full_name,
        phone=payload.phone,
        preferred_town=payload.preferred_town.strip() if payload.preferred_town else None,
    )
    db.add(customer)
    db.commit()
    db.refresh(user)
    db.refresh(customer)

    token, expires_in = create_access_token(user.id, user.role, user.email)
    return AuthTokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=_to_profile_out(user, customer),
    )


@router.post("/login", response_model=AuthTokenResponse)
def login_customer(payload: LoginRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    """Authenticate an existing customer and return a role-scoped JWT token."""
    normalized_email = payload.email.strip().lower()
    user = db.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated.",
        )

    if user.role != "customer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please use a customer account here. The Pharmacy Owner Dashboard will be available in Phase 2.",
        )

    customer = db.execute(select(Customer).where(Customer.user_id == user.id)).scalar_one_or_none()
    if not customer:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Customer profile record missing.",
        )

    token, expires_in = create_access_token(user.id, user.role, user.email)
    return AuthTokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=_to_profile_out(user, customer),
    )


@router.post("/logout")
def logout_customer(_: User = Depends(get_current_user)) -> dict:
    """Stateless JWT logout acknowledgment (client discards stored access token)."""
    return {"message": "Signed out successfully."}


@router.get("/me", response_model=CustomerProfileOut)
def get_my_profile(
    customer: Customer = Depends(get_current_customer),
    current_user: User = Depends(get_current_user),
) -> CustomerProfileOut:
    """Retrieve the authenticated customer's profile."""
    return _to_profile_out(current_user, customer)


@router.put("/me", response_model=CustomerProfileOut)
def update_my_profile(
    payload: ProfileUpdateRequest,
    customer: Customer = Depends(get_current_customer),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerProfileOut:
    """Update customer profile details."""
    customer.full_name = payload.full_name
    customer.phone = payload.phone
    customer.preferred_town = payload.preferred_town.strip() if payload.preferred_town else None
    db.commit()
    db.refresh(customer)
    return _to_profile_out(current_user, customer)


@router.post("/forgot-password")
def forgot_password(payload: PasswordResetRequest, db: Session = Depends(get_db)) -> dict:
    """Send a time-limited password reset link without revealing whether the account exists."""
    normalized_email = payload.email.strip().lower()
    user = db.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()
    if user and user.is_active:
        token = create_password_reset_token(user.id, user.email)
        reset_link = f"{get_settings().FRONTEND_BASE_URL}/reset-password?token={token}"
        try:
            send_email(
                user.email,
                "Reset your MEDVOX password",
                f"Use this link to reset your password. It expires in 30 minutes:\n{reset_link}",
                f"<p>Use this link to reset your password. It expires in 30 minutes:</p><p><a href=\"{reset_link}\">Reset password</a></p>",
            )
        except Exception:
            # Never expose delivery failures or account existence in the public response.
            pass
    return {"message": "If an active account exists for this email, a password reset link has been sent."}


@router.post("/reset-password")
def reset_password(payload: PasswordResetConfirmRequest, db: Session = Depends(get_db)) -> dict:
    """Reset an account password using a valid signed, short-lived reset token."""
    claims = decode_password_reset_token(payload.token)
    try:
        user_id = int(claims["sub"])
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid password reset link.") from exc

    user = db.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
    if not user or not user.is_active or user.email.lower() != str(claims["email"]).lower():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid password reset link.")

    user.password_hash = hash_password(payload.password)
    db.commit()
    return {"message": "Password updated successfully."}
