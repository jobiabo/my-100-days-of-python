import json

user = {
    "username": "Daniel",
    "email": "daniel@example.com",
    "active": True
}

data = json.dumps(user)

print(data)