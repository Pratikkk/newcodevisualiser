export type Language =
  | "javascript"
  | "typescript"
  | "python"
  | "cpp"
  | "java"
  | "go"
  | "ruby"
  | "sql";

export interface Sample {
  id: string;
  name: string;
  description: string;
  language: Language;
  code: string;
}

export const LANGUAGES: { id: Language; label: string; hint: string }[] = [
  { id: "javascript", label: "JavaScript", hint: "Runs in a real interpreter in your browser" },
  { id: "typescript", label: "TypeScript", hint: "Transpiled locally to JavaScript, then interpreted step by step" },
  { id: "python", label: "Python", hint: "Real CPython runtime — genuine steps & output" },
  { id: "cpp", label: "C++", hint: "Real g++ compile + run, AI-inferred steps" },
  { id: "java", label: "Java", hint: "Real OpenJDK run, AI-inferred steps" },
  { id: "go", label: "Go", hint: "Real compile + run (server), AI-inferred steps" },
  { id: "ruby", label: "Ruby", hint: "Real Ruby VM (WebAssembly) in your browser" },
  { id: "sql", label: "SQL", hint: "Runs in a mini in-browser database" },
];

export const SAMPLES: Sample[] = [
  {
    id: "js-fizzbuzz",
    name: "FizzBuzz",
    description: "Loops + conditions with the classic interview puzzle",
    language: "javascript",
    code: `// Classic FizzBuzz
for (let i = 1; i <= 15; i++) {
  if (i % 15 === 0) {
    console.log("FizzBuzz");
  } else if (i % 3 === 0) {
    console.log("Fizz");
  } else if (i % 5 === 0) {
    console.log("Buzz");
  } else {
    console.log(i);
  }
}`,
  },
  {
    id: "js-factorial",
    name: "Factorial (recursion)",
    description: "Watch function calls stack up and return",
    language: "javascript",
    code: `// Recursive factorial
function factorial(n) {
  if (n <= 1) {
    return 1;
  }
  return n * factorial(n - 1);
}

console.log(factorial(5));`,
  },
  {
    id: "js-bubblesort",
    name: "Bubble Sort",
    description: "Nested loops swapping array elements in place",
    language: "javascript",
    code: `// Bubble sort
let arr = [5, 1, 4, 2, 8];

for (let i = 0; i < arr.length - 1; i++) {
  for (let j = 0; j < arr.length - 1 - i; j++) {
    if (arr[j] > arr[j + 1]) {
      let temp = arr[j];
      arr[j] = arr[j + 1];
      arr[j + 1] = temp;
    }
  }
}

console.log(arr);`,
  },
  {
    id: "js-fibonacci",
    name: "Fibonacci",
    description: "A while loop building a sequence",
    language: "javascript",
    code: `// First 8 Fibonacci numbers
let a = 0;
let b = 1;
let count = 0;

while (count < 8) {
  console.log(a);
  let next = a + b;
  a = b;
  b = next;
  count++;
}`,
  },
  {
    id: "js-sum-array",
    name: "Sum with early exit",
    description: "while loop, arrays, and a break statement",
    language: "javascript",
    code: `// Sum numbers until we hit a negative one
let numbers = [3, 7, 2, -1, 9];
let sum = 0;
let i = 0;

while (i < numbers.length) {
  if (numbers[i] < 0) {
    break;
  }
  sum += numbers[i];
  i++;
}

console.log("sum: " + sum);`,
  },
  {
    id: "js-collatz",
    name: "Collatz steps",
    description: "If/else inside a while loop with a counter",
    language: "javascript",
    code: `// Collatz conjecture for n = 6
let n = 6;
let steps = 0;

while (n !== 1) {
  if (n % 2 === 0) {
    n = n / 2;
  } else {
    n = 3 * n + 1;
  }
  steps++;
}

console.log("steps: " + steps);`,
  },
  {
    id: "js-set-map",
    name: "Set & Map",
    description: "Dedup with a Set, count with a Map — data-structure engine demo",
    language: "javascript",
    code: `// Deduplicate with a Set
const nums = [1, 2, 2, 3, 3, 3];
const seen = new Set(nums);

console.log("unique: " + seen.size);
console.log("has 2? " + seen.has(2));
seen.delete(2);
console.log("after delete: " + seen.size);

// Count word frequencies with a Map
const words = ["red", "blue", "red", "green", "blue", "red"];
const counts = new Map();

for (const w of words) {
  if (counts.has(w)) {
    counts.set(w, counts.get(w) + 1);
  } else {
    counts.set(w, 1);
  }
}

console.log("red -> " + counts.get("red"));
console.log("blue -> " + counts.get("blue"));
console.log("green -> " + counts.get("green"));
console.log("words tracked: " + counts.size);`,
  },
  {
    id: "py-fizzbuzz",
    name: "FizzBuzz",
    description: "Loops + conditions with the classic interview puzzle",
    language: "python",
    code: `# Classic FizzBuzz
for i in range(1, 16):
    if i % 15 == 0:
        print("FizzBuzz")
    elif i % 3 == 0:
        print("Fizz")
    elif i % 5 == 0:
        print("Buzz")
    else:
        print(i)`,
  },
  {
    id: "py-bubblesort",
    name: "Bubble Sort",
    description: "Nested loops with Python tuple swapping",
    language: "python",
    code: `# Bubble sort
arr = [5, 1, 4, 2, 8]

for i in range(len(arr) - 1):
    for j in range(len(arr) - 1 - i):
        if arr[j] > arr[j + 1]:
            arr[j], arr[j + 1] = arr[j + 1], arr[j]

print(arr)`,
  },
  {
    id: "py-fibonacci",
    name: "Fibonacci",
    description: "A while loop building the sequence",
    language: "python",
    code: `# First 8 Fibonacci numbers
a = 0
b = 1
count = 0

while count < 8:
    print(a)
    nxt = a + b
    a = b
    b = nxt
    count += 1`,
  },
  {
    id: "py-greet",
    name: "Greeting function",
    description: "A function definition and call with string formatting",
    language: "python",
    code: `# A small function with an f-string
def greet(name, times):
    for i in range(times):
        print(f"Hello {name}, number {i + 1}")
    return "done"

result = greet("Ada", 3)
print(result)`,
  },
  {
    id: "ts-greet",
    name: "Typed greeting",
    description: "Type annotations, interfaces and a function with typed parameters",
    language: "typescript",
    code: `interface Person {
  name: string;
  age: number;
}

function greet(person: Person): string {
  return "Hello, " + person.name + " (" + person.age + ")";
}

const ada: Person = { name: "Ada", age: 30 };
console.log(greet(ada));`,
  },
  {
    id: "ts-fizzbuzz",
    name: "FizzBuzz",
    description: "Loops + conditions with typed variables",
    language: "typescript",
    code: `for (let i = 1; i <= 15; i++) {
  const out: string[] = [];
  if (i % 3 === 0) out.push("Fizz");
  if (i % 5 === 0) out.push("Buzz");
  console.log(out.length ? out.join("") : String(i));
}`,
  },
  {
    id: "ts-sort",
    name: "Array sort with types",
    description: "Typed array, arrow function and .sort()",
    language: "typescript",
    code: `const numbers: number[] = [5, 1, 4, 2, 8];

numbers.sort((a: number, b: number) => a - b);

console.log(numbers);`,
  },
  {
    id: "ts-class",
    name: "Class with types",
    description: "Class, constructor, methods and `new`",
    language: "typescript",
    code: `class Counter {
  private count: number = 0;

  increment(): void {
    this.count += 1;
  }

  get value(): number {
    return this.count;
  }
}

const c = new Counter();
c.increment();
c.increment();
console.log(c.value);`,
  },
  {
    id: "cpp-fibonacci",
    name: "Fibonacci",
    description: "A for loop building the sequence",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int main() {
    int a = 0;
    int b = 1;

    for (int count = 0; count < 8; count++) {
        cout << a << endl;
        int next = a + b;
        a = b;
        b = next;
    }
    return 0;
}`,
  },
  {
    id: "cpp-grades",
    name: "Grade classifier",
    description: "if / else if / else chain inside main",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int main() {
    int score = 87;

    if (score >= 90) {
        cout << "Grade A" << endl;
    } else if (score >= 80) {
        cout << "Grade B" << endl;
    } else if (score >= 70) {
        cout << "Grade C" << endl;
    } else {
        cout << "Grade F" << endl;
    }
    return 0;
}`,
  },
  {
    id: "cpp-factorial",
    name: "Factorial (function)",
    description: "A helper function called from main",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int factorial(int n) {
    int result = 1;
    for (int i = 2; i <= n; i++) {
        result *= i;
    }
    return result;
}

int main() {
    cout << factorial(5) << endl;
    return 0;
}`,
  },
  {
    id: "cpp-sum-array",
    name: "Sum with early exit",
    description: "while loop over an array with a break",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int main() {
    int numbers[] = {3, 7, 2, -1, 9};
    int n = 5;
    int sum = 0;
    int i = 0;

    while (i < n) {
        if (numbers[i] < 0) {
            break;
        }
        sum += numbers[i];
        i++;
    }

    cout << "sum: " << sum << endl;
    return 0;
}`,
  },
  {
    id: "cpp-stl-showcase",
    name: "STL vector + algorithms",
    description: "std::vector with push_back, sort, accumulate and a range-for loop",
    language: "cpp",
    code: `#include <iostream>
#include <vector>
#include <algorithm>
#include <numeric>
using namespace std;

int main() {
    vector<int> nums;

    nums.push_back(42);
    nums.push_back(7);
    nums.push_back(19);
    nums.push_back(3);
    cout << "after push_backs: " << nums[0] << " " << nums[1] << endl;

    sort(nums.begin(), nums.end());
    cout << "sorted: " << nums[0] << " " << nums[1] << " " << nums[2] << endl;

    int total = accumulate(nums.begin(), nums.end(), 0);
    cout << "sum: " << total << endl;

    for (int x : nums) {
        if (x > 5) {
            cout << "big: " << x << endl;
        }
    }

    nums.pop_back();
    cout << "size after pop_back: " << nums.size() << endl;
    return 0;
}`,
  },
  {
    id: "cpp-oop-shapes",
    name: "OOP: classes & inheritance",
    description: "A Shape base class, a derived Circle and a constructor chain",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

class Shape {
public:
    string name;

    Shape(string n) {
        name = n;
        cout << "shape created: " << name << endl;
    }

    double area() {
        return 0.0;
    }
};

class Square : public Shape {
public:
    double side;

    Square(double s) : Shape("square") {
        side = s;
    }

    double area() {
        return side * side;
    }
};

int main() {
    Square sq(3.0);
    cout << "side: " << sq.side << endl;
    cout << "area: " << sq.area() << endl;

    sq.side = 5.0;
    cout << "new area: " << sq.area() << endl;
    cout << "name: " << sq.name << endl;
    return 0;
}`,
  },
  {
    id: "js-binary-search",
    name: "Binary Search",
    description: "Halve the search space each step — O(log n) thinking in action",
    language: "javascript",
    code: `// Binary search on a sorted array
let data = [2, 5, 8, 12, 16, 23, 38, 56, 72, 91];
let target = 23;

let low = 0;
let high = data.length - 1;
let found = -1;

while (low <= high) {
  let mid = Math.floor((low + high) / 2);
  console.log("checking index " + mid + " = " + data[mid]);
  if (data[mid] === target) {
    found = mid;
    break;
  } else if (data[mid] < target) {
    low = mid + 1;
  } else {
    high = mid - 1;
  }
}

if (found === -1) {
  console.log("not found");
} else {
  console.log("found at index " + found);
}`,
  },
  {
    id: "js-merge-sort",
    name: "Merge Sort (recursion)",
    description: "Divide and conquer — watch the recursion tree split and merge",
    language: "javascript",
    code: `// Merge sort: split until single items, then merge in order
function mergeSort(arr) {
  if (arr.length <= 1) {
    return arr;
  }
  let mid = Math.floor(arr.length / 2);
  let left = mergeSort(arr.slice(0, mid));
  let right = mergeSort(arr.slice(mid));
  return merge(left, right);
}

function merge(a, b) {
  let result = [];
  while (a.length > 0 && b.length > 0) {
    if (a[0] <= b[0]) {
      result.push(a.shift());
    } else {
      result.push(b.shift());
    }
  }
  while (a.length > 0) {
    result.push(a.shift());
  }
  while (b.length > 0) {
    result.push(b.shift());
  }
  return result;
}

console.log(mergeSort([6, 3, 8, 1, 9, 2]));`,
  },
  {
    id: "js-insertion-sort",
    name: "Insertion Sort",
    description: "Shift elements right to insert each new card in place",
    language: "javascript",
    code: `// Insertion sort: grow a sorted prefix one card at a time
let cards = [7, 3, 9, 1, 5];

for (let i = 1; i < cards.length; i++) {
  let key = cards[i];
  let j = i - 1;
  while (j >= 0 && cards[j] > key) {
    cards[j + 1] = cards[j];
    j--;
  }
  cards[j + 1] = key;
  console.log("after pass " + i + ": " + cards.join(" "));
}

console.log("sorted: " + cards);`,
  },
  {
    id: "js-tower-hanoi",
    name: "Tower of Hanoi (recursion)",
    description: "Classic recursive puzzle — 2^n moves, a perfect recursion tree",
    language: "javascript",
    code: `// Move n disks from 'from' to 'to' using 'via'
function hanoi(n, from, to, via) {
  if (n === 1) {
    console.log("disk 1: " + from + " -> " + to);
    return 1;
  }
  let moves = hanoi(n - 1, from, via, to);
  console.log("disk " + n + ": " + from + " -> " + to);
  moves = moves + hanoi(n - 1, via, to, from);
  return moves + 1;
}

let total = hanoi(3, "A", "C", "B");
console.log("total moves: " + total);`,
  },
  {
    id: "js-dom-builder",
    name: "DOM Builder",
    description: "Create elements, set attributes and append them to document.body — watch the DOM tree grow",
    language: "javascript",
    code: `// Build a page structure in the virtual DOM
let heading = document.createElement("h1");
heading.textContent = "My Day";

let list = document.createElement("ul");
list.id = "todo";

let tasks = ["Read", "Code", "Sleep"];
for (const task of tasks) {
  let item = document.createElement("li");
  item.className = "task";
  item.textContent = task;
  list.appendChild(item);
}

let app = document.createElement("div");
app.id = "app";
app.setAttribute("class", "container");
app.appendChild(heading);
app.appendChild(list);

document.body.appendChild(app);
console.log("appended: " + app.id);
console.log("children: " + document.body.children.length);`,
  },
  {
    id: "js-dom-advanced",
    name: "DOM Advanced (styles, dataset, events)",
    description: "Inline styles, dataset, classList, insertBefore, cloneNode and event dispatch — all in the DOM tab",
    language: "javascript",
    code: `// Advanced virtual DOM: styles, dataset, classes, surgery + events
let card = document.createElement("div");
card.id = "card";
card.className = "panel";
card.style.color = "teal";
card.style.padding = "12px";
card.dataset.kind = "widget";
card.dataset.priority = "2";

let first = document.createElement("p");
first.textContent = "first paragraph";
card.appendChild(first);

// insertBefore: add a header in front of the paragraph
let head = document.createElement("h2");
head.textContent = "Header";
card.insertBefore(head, first);

// cloneNode + append: duplicate the paragraph
let copy = first.cloneNode(true);
copy.textContent = "cloned paragraph";
card.appendChild(copy);

// fragment: build two items off-tree, then splice them in
let frag = document.createDocumentFragment();
let b1 = document.createElement("li");
b1.textContent = "item A";
let b2 = document.createElement("li");
b2.textContent = "item B";
frag.appendChild(b1);
frag.appendChild(b2);
card.appendChild(frag);

// attach the card first so events can bubble up to document.body
document.body.appendChild(card);

// events: register handlers, then fire one
let clicks = 0;
card.addEventListener("click", function () {
  clicks = clicks + 1;
  console.log("click handler fired, total: " + clicks);
});
document.body.addEventListener("click", function () {
  console.log("document also saw the click (bubbling)");
});
card.click();

card.classList.toggle("highlighted");
card.classList.replace("panel", "card");

document.body.appendChild(card);
console.log("dataset.kind: " + card.dataset.kind);
console.log("classes: " + card.className);
console.log("children: " + card.children.length);`,
  },
  {
    id: "js-matrix-multiply",
    name: "Matrix Multiply (2D arrays)",
    description: "Triple nested loops over 2D arrays — O(n^3) complexity",
    language: "javascript",
    code: `// Multiply two 2x2 matrices
let A = [[1, 2], [3, 4]];
let B = [[5, 6], [7, 8]];
let C = [[0, 0], [0, 0]];

for (let i = 0; i < 2; i++) {
  for (let j = 0; j < 2; j++) {
    let sum = 0;
    for (let k = 0; k < 2; k++) {
      sum = sum + A[i][k] * B[k][j];
    }
    C[i][j] = sum;
    console.log("C[" + i + "][" + j + "] = " + sum);
  }
}

console.log("result: " + C.join(" | "));`,
  },
  {
    id: "js-primes",
    name: "Prime Hunter",
    description: "Nested loop with early exit finds all primes up to 30",
    language: "javascript",
    code: `// Find every prime up to 30 by trial division
let count = 0;

for (let n = 2; n <= 30; n++) {
  let isPrime = true;
  for (let d = 2; d * d <= n; d++) {
    if (n % d === 0) {
      isPrime = false;
      break;
    }
  }
  if (isPrime) {
    console.log(n + " is prime");
    count++;
  }
}

console.log("found " + count + " primes");`,
  },
  {
    id: "js-gcd",
    name: "GCD (Euclid recursion)",
    description: "One self-call per level — see linear recursion unwind",
    language: "javascript",
    code: `// Greatest common divisor, Euclid's algorithm
function gcd(a, b) {
  if (b === 0) {
    return a;
  }
  console.log("gcd(" + a + ", " + b + ")");
  return gcd(b, a % b);
}

console.log(gcd(48, 18));`,
  },
  {
    id: "py-binary-search",
    name: "Binary Search",
    description: "Halve the search space each step — O(log n)",
    language: "python",
    code: `# Binary search on a sorted list
data = [2, 5, 8, 12, 16, 23, 38, 56]
target = 23

low = 0
high = len(data) - 1
found = -1

while low <= high:
    mid = (low + high) // 2
    print(f"checking index {mid} = {data[mid]}")
    if data[mid] == target:
        found = mid
        break
    elif data[mid] < target:
        low = mid + 1
    else:
        high = mid - 1

print(f"found at index {found}")`,
  },
  {
    id: "py-merge-sort",
    name: "Merge Sort (recursion)",
    description: "Divide and conquer with list slicing",
    language: "python",
    code: `# Merge sort: split, sort halves, merge in order
def merge_sort(arr):
    if len(arr) <= 1:
        return arr
    mid = len(arr) // 2
    left = merge_sort(arr[:mid])
    right = merge_sort(arr[mid:])
    return merge(left, right)

def merge(a, b):
    result = []
    while len(a) > 0 and len(b) > 0:
        if a[0] <= b[0]:
            result.append(a.pop(0))
        else:
            result.append(b.pop(0))
    while len(a) > 0:
        result.append(a.pop(0))
    while len(b) > 0:
        result.append(b.pop(0))
    return result

print(merge_sort([6, 3, 8, 1, 9, 2]))`,
  },
  {
    id: "py-hanoi",
    name: "Tower of Hanoi (recursion)",
    description: "Classic recursive puzzle — 2^n moves in a branching tree",
    language: "python",
    code: `# Move n disks from 'from' to 'to' using 'via'
def hanoi(n, from_peg, to_peg, via_peg):
    if n == 1:
        print(f"disk 1: {from_peg} -> {to_peg}")
        return 1
    moves = hanoi(n - 1, from_peg, via_peg, to_peg)
    print(f"disk {n}: {from_peg} -> {to_peg}")
    moves = moves + hanoi(n - 1, via_peg, to_peg, from_peg)
    return moves + 1

total = hanoi(3, "A", "C", "B")
print(f"total moves: {total}")`,
  },
  {
    id: "cpp-binary-search",
    name: "Binary Search",
    description: "Halve the search space each step — O(log n)",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int main() {
    int data[] = {2, 5, 8, 12, 16, 23, 38, 56};
    int n = 8;
    int target = 23;

    int low = 0;
    int high = n - 1;
    int found = -1;

    while (low <= high) {
        int mid = low + (high - low) / 2;
        cout << "checking index " << mid << endl;
        if (data[mid] == target) {
            found = mid;
            break;
        } else if (data[mid] < target) {
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }

    cout << "found at index " << found << endl;
    return 0;
}`,
  },
  {
    id: "cpp-selection-sort",
    name: "Selection Sort",
    description: "Find the minimum, swap it to the front — O(n^2)",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int main() {
    int arr[] = {64, 25, 12, 22, 11};
    int n = 5;

    for (int i = 0; i < n - 1; i++) {
        int minIdx = i;
        for (int j = i + 1; j < n; j++) {
            if (arr[j] < arr[minIdx]) {
                minIdx = j;
            }
        }
        int temp = arr[i];
        arr[i] = arr[minIdx];
        arr[minIdx] = temp;
        cout << "pass " << i + 1 << ": min is " << arr[i] << endl;
    }

    cout << "sorted!" << endl;
    return 0;
}`,
  },
  {
    id: "cpp-matrix-multiply",
    name: "Matrix Multiply",
    description: "Triple nested loops over 2D arrays — O(n^3)",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int main() {
    int A[2][2] = {{1, 2}, {3, 4}};
    int B[2][2] = {{5, 6}, {7, 8}};
    int C[2][2] = {{0, 0}, {0, 0}};

    for (int i = 0; i < 2; i++) {
        for (int j = 0; j < 2; j++) {
            int sum = 0;
            for (int k = 0; k < 2; k++) {
                sum += A[i][k] * B[k][j];
            }
            C[i][j] = sum;
            cout << "C[" << i << "][" << j << "] = " << sum << endl;
        }
    }

    cout << "done!" << endl;
    return 0;
}`,
  },
  {
    id: "cpp-gcd",
    name: "GCD (Euclid recursion)",
    description: "One self-call per level — linear recursion",
    language: "cpp",
    code: `#include <iostream>
using namespace std;

int gcd(int a, int b) {
    if (b == 0) {
        return a;
    }
    cout << "gcd(" << a << ", " << b << ")" << endl;
    return gcd(b, a % b);
}

int main() {
    cout << gcd(48, 18) << endl;
    return 0;
}`,
  },
  {
    id: "java-fibonacci",
    name: "Fibonacci",
    description: "A for loop inside main building the sequence",
    language: "java",
    code: `// First 8 Fibonacci numbers
public class Main {
    public static void main(String[] args) {
        int a = 0;
        int b = 1;
        for (int count = 0; count < 8; count++) {
            System.out.println(a);
            int next = a + b;
            a = b;
            b = next;
        }
    }
}`,
  },
  {
    id: "java-grades",
    name: "Grade classifier",
    description: "if / else if / else chain inside main",
    language: "java",
    code: `// Classify a test score
public class Main {
    public static void main(String[] args) {
        int score = 87;

        if (score >= 90) {
            System.out.println("Grade A");
        } else if (score >= 80) {
            System.out.println("Grade B");
        } else if (score >= 70) {
            System.out.println("Grade C");
        } else {
            System.out.println("Grade F");
        }
    }
}`,
  },
  {
    id: "java-factorial",
    name: "Factorial (static method)",
    description: "A helper method called from main",
    language: "java",
    code: `// Factorial with a static helper method
public class Main {
    public static int factorial(int n) {
        int result = 1;
        for (int i = 2; i <= n; i++) {
            result *= i;
        }
        return result;
    }

    public static void main(String[] args) {
        System.out.println(factorial(5));
    }
}`,
  },
  {
    id: "go-fibonacci",
    name: "Fibonacci",
    description: "A for loop with := short variables in main",
    language: "go",
    code: `// First 8 Fibonacci numbers
package main

import "fmt"

func main() {
    a := 0
    b := 1

    for count := 0; count < 8; count++ {
        fmt.Println(a)
        next := a + b
        a = b
        b = next
    }
}`,
  },
  {
    id: "go-sum-array",
    name: "Sum with early exit",
    description: "for loop over a slice with a break",
    language: "go",
    code: `// Sum numbers until we hit a negative one
package main

import "fmt"

func main() {
    numbers := []int{3, 7, 2, -1, 9}
    sum := 0

    for i := 0; i < len(numbers); i++ {
        if numbers[i] < 0 {
            break
        }
        sum += numbers[i]
    }

    fmt.Println("sum:", sum)
}`,
  },
  {
    id: "go-collatz",
    name: "Collatz steps",
    description: "If/else inside a for loop with a counter",
    language: "go",
    code: `// Collatz conjecture for n = 6
package main

import "fmt"

func main() {
    n := 6
    steps := 0

    for n != 1 {
        if n%2 == 0 {
            n = n / 2
        } else {
            n = 3*n + 1
        }
        steps++
    }

    fmt.Println("steps:", steps)
}`,
  },
  {
    id: "ruby-fizzbuzz",
    name: "FizzBuzz",
    description: "A method with a times loop and puts",
    language: "ruby",
    code: `# Classic FizzBuzz
def fizzbuzz(limit)
  (1..limit).each do |i|
    if i % 15 == 0
      puts "FizzBuzz"
    elsif i % 3 == 0
      puts "Fizz"
    elsif i % 5 == 0
      puts "Buzz"
    else
      puts i
    end
  end
end

fizzbuzz(10)`,
  },
  {
    id: "ruby-factorial",
    name: "Factorial (recursion)",
    description: "Watch method calls stack up and return",
    language: "ruby",
    code: `# Recursive factorial
def factorial(n)
  return 1 if n <= 1
  n * factorial(n - 1)
end

puts factorial(5)`,
  },
  {
    id: "ruby-countdown",
    name: "While countdown",
    description: "A while loop counting down with a counter",
    language: "ruby",
    code: `# Countdown from 5
def countdown(start)
  while start > 0
    puts start
    start -= 1
  end
  puts "Liftoff!"
end

countdown(5)`,
  },
  {
    id: "sql-crud",
    name: "CRUD basics",
    description: "Create a table, insert, query, update and delete rows",
    language: "sql",
    code: `-- Create a users table and work with it
CREATE TABLE users (
  id INT PRIMARY KEY,
  name TEXT,
  age INT
);

INSERT INTO users VALUES (1, 'Ada', 36);
INSERT INTO users VALUES (2, 'Grace', 45), (3, 'Linus', 55);

SELECT * FROM users;

UPDATE users SET age = 37 WHERE name = 'Ada';

SELECT name, age FROM users WHERE age > 40 ORDER BY age DESC;

DELETE FROM users WHERE id = 3;

SELECT * FROM users;`,
  },
  {
    id: "sql-employees",
    name: "Filtered queries",
    description: "WHERE with AND/OR, IN, LIKE, ORDER BY and LIMIT",
    language: "sql",
    code: `-- Hiring database: filter and sort
CREATE TABLE employees (
  id INT PRIMARY KEY,
  name TEXT,
  dept TEXT,
  salary INT
);

INSERT INTO employees VALUES
  (1, 'Ada', 'eng', 120),
  (2, 'Grace', 'eng', 135),
  (3, 'Marie', 'science', 110),
  (4, 'Nikola', 'science', 95),
  (5, 'Rosalind', 'science', 105),
  (6, 'Alan', 'eng', 100);

SELECT name, salary FROM employees WHERE dept = 'eng' AND salary >= 110;

SELECT name, dept FROM employees WHERE dept IN ('science', 'eng') ORDER BY salary DESC LIMIT 3;

SELECT name FROM employees WHERE name LIKE '%a%' OR salary < 100;`,
  },
  {
    id: "sql-joins",
    name: "Joins & foreign keys",
    description: "INNER and LEFT JOIN across two related tables — see which rows match",
    language: "sql",
    code: `-- Customers and their orders: watch rows match up in the join flow
CREATE TABLE customers (
  id INT PRIMARY KEY,
  name TEXT,
  city TEXT
);

CREATE TABLE orders (
  id INT PRIMARY KEY,
  customer_id INT REFERENCES customers(id),
  item TEXT,
  amount INT
);

INSERT INTO customers VALUES
  (1, 'Ada', 'London'),
  (2, 'Grace', 'Berlin'),
  (3, 'Linus', 'Oslo');

INSERT INTO orders VALUES
  (101, 1, 'keyboard', 45),
  (102, 1, 'monitor', 180),
  (103, 2, 'laptop', 900),
  (104, 4, 'mouse', 25);

-- INNER JOIN: only customers with matching orders appear
SELECT name, item, amount FROM customers JOIN orders ON customers.id = orders.customer_id;

-- LEFT JOIN: every customer is kept, missing orders become NULLs
SELECT name, item FROM customers LEFT JOIN orders ON customers.id = orders.customer_id;

-- Joins work with aggregates too
SELECT COUNT(*) AS total_orders, SUM(amount) AS revenue
FROM customers JOIN orders ON customers.id = orders.customer_id;`,
  },
  {
    id: "sql-aggregates",
    name: "Aggregates",
    description: "COUNT, SUM, AVG, MIN and MAX over a table",
    language: "sql",
    code: `-- Summary statistics over a books table
CREATE TABLE books (
  id INT PRIMARY KEY,
  title TEXT,
  price INT
);

INSERT INTO books VALUES
  (1, 'Dune', 18),
  (2, 'Neuromancer', 14),
  (3, 'Foundation', 12),
  (4, 'I Robot', 9),
  (5, 'Hyperion', 16);

SELECT COUNT(*) AS total, SUM(price) AS total_price FROM books;

SELECT AVG(price) AS average FROM books;

SELECT MIN(price) AS cheapest, MAX(price) AS priciest FROM books;`,
  },
  {
    id: "sql-groupby",
    name: "Grouping & having",
    description: "GROUP BY, HAVING and DISTINCT — summarize rows into groups",
    language: "sql",
    code: `-- Group rows and filter the groups
CREATE TABLE sales (
  id INT PRIMARY KEY,
  region TEXT,
  product TEXT,
  amount INT
);

INSERT INTO sales VALUES
  (1, 'north', 'apples', 120),
  (2, 'north', 'pears', 80),
  (3, 'south', 'apples', 200),
  (4, 'south', 'apples', 60),
  (5, 'east', 'pears', 150),
  (6, 'east', 'apples', 90);

-- Total sales per region (one output row per group)
SELECT region, SUM(amount) AS total FROM sales GROUP BY region;

-- WHERE filters rows BEFORE grouping; HAVING filters the groups AFTER
SELECT region, SUM(amount) AS total
FROM sales GROUP BY region HAVING SUM(amount) > 250;

-- Which region/product pairs actually exist? (duplicates removed)
SELECT DISTINCT region, product FROM sales;

-- Group + aggregate + sort + trim, all together
SELECT region, COUNT(*) AS n, AVG(amount) AS avg_sale
FROM sales GROUP BY region ORDER BY avg_sale DESC LIMIT 2;`,
  },
  {
    id: "sql-transactions",
    name: "Transactions",
    description: "BEGIN, COMMIT and ROLLBACK — stage changes, keep them or undo them",
    language: "sql",
    code: `-- Bank account: every transfer should happen completely or not at all
CREATE TABLE accounts (
  id INT PRIMARY KEY,
  owner TEXT,
  balance INT
);

INSERT INTO accounts VALUES (1, 'Ada', 100), (2, 'Linus', 50);

-- Transaction 1: a valid transfer — stage it, then make it permanent
BEGIN;

UPDATE accounts SET balance = 80 WHERE id = 1;
UPDATE accounts SET balance = 70 WHERE id = 2;

SELECT * FROM accounts;

COMMIT;

-- Transaction 2: an overdrawn transfer — stage it, then undo everything
BEGIN;

UPDATE accounts SET balance = 0 WHERE id = 1;
UPDATE accounts SET balance = 120 WHERE id = 2;

SELECT * FROM accounts;

ROLLBACK;

-- The ROLLBACK restored the committed state: 80 and 70
SELECT * FROM accounts;`,
  },
];
