export interface Sample {
  id: string;
  name: string;
  description: string;
  code: string;
}

export const SAMPLES: Sample[] = [
  {
    id: "fizzbuzz",
    name: "FizzBuzz",
    description: "Loops + conditions with the classic interview puzzle",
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
    id: "factorial",
    name: "Factorial (recursion)",
    description: "Watch function calls stack up and return",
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
    id: "bubblesort",
    name: "Bubble Sort",
    description: "Nested loops swapping array elements in place",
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
    id: "fibonacci",
    name: "Fibonacci",
    description: "A while loop building a sequence",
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
    id: "sum-array",
    name: "Sum with early exit",
    description: "while loop, arrays, and a break statement",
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
    id: "collatz",
    name: "Collatz steps",
    description: "If/else inside a while loop with a counter",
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
];
