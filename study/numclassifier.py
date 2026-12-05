def classify_number(number):
    if number > 0:
        return "Positive"
    elif number < 0:
        return "Negative"
    else:
        return "Zero"

print(classify_number(10))   # Positive
print(classify_number(-5))   # Negative
print(classify_number(0))  