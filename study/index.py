def minChangesToValidPassword(password):
    # Write your code here
    count = 0
    i = 1
    while i < len(password):

        if password[i] == password[i-1]:
            count+=1
            i+=2
            print(type(i))
        else:
            i+=1
    return count

print(minChangesToValidPassword("abbba"))