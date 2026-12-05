import json

user = {
    "username": "Daniel",
    "active": True
}

data = json.dumps(user)

result = json.loads(data)

print(result["username"])