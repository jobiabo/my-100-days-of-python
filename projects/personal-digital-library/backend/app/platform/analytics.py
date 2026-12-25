"""UTC analytics retention (13 calendar months, independent of private reading records)."""
import calendar
from datetime import date

def cutoff_day(today: date) -> date:
    month_index=today.year*12+today.month-1-13
    year,month=divmod(month_index,12)
    month+=1
    return today.replace(year=year,month=month,day=min(today.day,calendar.monthrange(year,month)[1]))
