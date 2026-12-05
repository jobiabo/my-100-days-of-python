def colab():
    user = {
    "username": "Daniel",
    "email": "daniel@example.com",
    "is_active": True,
    "groups": ["Python Developers", "Backend Engineers"]
    }

    print(user["username"])
    print(user["email"])

    if user["is_active"]:
        print("User is active")

    else:
        print("User not active")

    group_member = len(user["groups"])
    print(f"Number of group user belongs to {group_member}")

colab()
