export type Language = "javascript" | "python" | "cpp";

export interface Sample {
  id: string;
  name: string;
  description: string;
  language: Language;
  code: string;
}

export const LANGUAGES: { id: Language; label: string; hint: string }[] = [
  { id: "javascript", label: "JavaScript", hint: "Runs in a real interpreter in your browser" },
  { id: "python", label: "Python", hint: "AI-simulated step trace" },
  { id: "cpp", label: "C++", hint: "AI-simulated step trace" },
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
];
