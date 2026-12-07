import requests

url = "https://weather.googleapis.com/v1/forecast/days:lookup"
param = {
    "key": "",
    "location.latitude": 7.1989,  
    "location.longitude": 8.1332,

}

response = requests.get(url, params=param)
# data = response.json()
# print(data[""])
print(response.status_code)
print(response.json())