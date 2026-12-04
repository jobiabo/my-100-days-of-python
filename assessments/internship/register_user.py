def register_user(username, password):
    check_username = username.lower().strip()
    if check_username == "":
        return "Username required"
    elif len(password) < 8:
        return "Password too short"
    else:
        return "Registration successful"

username = "          "
password = "12345678"
print(register_user(username, password))