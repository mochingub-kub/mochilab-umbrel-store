export const categories=Object.freeze({skincare:'สกินแคร์',makeup:'เมคอัพ',perfume:'น้ำหอม',free_gift:'ของแถม'});
export const isCategory=value=>Object.hasOwn(categories,value);
export const categoryLabel=value=>isCategory(value)?categories[value]:value??'ยังไม่ระบุหมวด';
