"""Request schemas for owner-managed pharmacy staff accounts."""

from typing import Annotated, Literal

from pydantic import BaseModel, StringConstraints, field_validator, model_validator

from app.core.phone import normalize_iranian_mobile
from app.core.security import validate_password_policy

# Owners may create only manager and employee accounts. Owner and super_admin
# accounts are never created through the staff endpoints.
StaffRole = Literal["manager", "employee"]


class StaffCreateRequest(BaseModel):
    full_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=150)
    ]
    mobile_number: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=32)
    ]
    password: Annotated[str, StringConstraints(min_length=8, max_length=128)]
    role: StaffRole

    @field_validator("mobile_number")
    @classmethod
    def valid_mobile(cls, value: str) -> str:
        return normalize_iranian_mobile(value)

    @field_validator("password")
    @classmethod
    def strong_enough_password(cls, value: str) -> str:
        return validate_password_policy(value)


class StaffUpdateRequest(BaseModel):
    """Change a staff member's role, active state, or both."""

    role: StaffRole | None = None
    is_active: bool | None = None

    @model_validator(mode="after")
    def require_explicit_change(self) -> "StaffUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("حداقل یک مورد برای تغییر مشخص کنید.")

        for field_name in self.model_fields_set:
            if getattr(self, field_name) is None:
                raise ValueError("مقدار ارسالی برای تغییر نمی‌تواند خالی باشد.")

        return self
